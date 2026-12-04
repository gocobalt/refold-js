# Testing multiple SDK versions — implementation brief

Status: **implemented 2026-12-04.** The multi-version smoke described below is built and passing on
chromium + webkit: `e2e/harness/versions.json` (the version/check list), `e2e/harness/vendor-versions.mjs`
(the loader), `e2e/harness/version-smoke.html` (the shim page), `e2e/version-smoke.spec.ts` (the spec);
wired via the Playwright `webServer` command, `resolveJsonModule` in `e2e/tsconfig.json`, `fetch-depth: 0`
on the `e2e-smoke` CI checkout, and `e2e/harness/vendor/` gitignored. This doc remains the rationale.
Every repo claim here was checked against the repo on 2026-12-04.

## The requirement

**Be able to test multiple published versions of the SDK — one pinned version at a time — without
requiring the same test suite to pass against each.** The point is a *capability*: given a version
(a tag, an npm version, a CDN build), load it and run checks against it, so we can answer "does
version X still load and work as a browser/bundler consumer sees it?" Per-version checks may differ;
there is no requirement that one suite runs everywhere.

## Approach in one paragraph

The SDK ships as a **single CommonJS file** (`refold.js`) that a browser consumer loads with a
`<script>` + a `var exports = {}` shim and reaches as `exports.Refold`. That load path is
**version-agnostic and zero-dependency** — every published version from the rebrand (10.0.0) on is
the same shape — so *one* parameterized harness page can load *any* version's `refold.js` and smoke
it. "Testing a version" reduces to **(1) materialize that version's `refold.js` into the served
directory, then (2) point the page at it.** No esbuild, no UAT, no backend. A Playwright spec
iterates a version list and asserts a per-version smoke. This is deterministic, offline, and runs in
the existing no-secrets CI job.

## Verified context

**Two consumer surfaces; no customer tarball.** The only artifact is the npm package, served by npm
and jsdelivr:
- **npm / bundler:** `npm install @refoldai/refold-js@X` → `import { Refold }`.
- **Browser via jsdelivr, pinned:**
  ```html
  <script>var exports = {};</script>
  <script src="https://cdn.jsdelivr.net/npm/@refoldai/refold-js@10.7.0"></script>
  <!-- CommonJS → reachable as exports.Refold (NOT window.RefoldSDK, which is the esbuild harness only) -->
  ```

**Version facts.** git tag ↔ npm version ↔ jsdelivr artifact line up exactly (`npm-publish.yml` builds
from `refold.ts` on release; CI gate `git diff --exit-code -- refold.js refold.d.ts` guarantees
committed == shipped). Registry today: npm `latest` = **10.7.0**; npm `beta` = **10.9.0-beta.1**
(10.8.0 / 10.9.0 are betas only). Every tag back to the rebrand has its exact `refold.js` reachable
offline via `git show <tag>:refold.js`.

**The serving constraint that shapes the design.** `e2e/harness/serve.mjs` roots at `e2e/harness/`
and **403s any path above root** (`if (!file.startsWith(root)) 403`). The repo-root `refold.js` and
any vendored version are outside that dir, so the page **cannot** `../../`-reference them — each
version's file must be **copied into `e2e/harness/`** first. That copy step is the version loader.

**What CI already does (do not rebuild).** `ci.yml` job "Unit tests, build and package checks":
`npm test` (78 unit tests incl. the version-labeled `[regression v10.2 … v10.8]` guards);
"Committed build is up to date"; "Package contains only the SDK" (`npm pack --dry-run` file-set
assert). The no-secrets `e2e-smoke` job runs `npx playwright test --project=chromium --project=webkit`
— **this is where the version smoke runs.** Live UAT lives in `e2e-live.yml` (secrets-gated, serial
on one account) and is **not** used here.

---

## Design

Three small pieces. Nothing touches `build.mjs` or `index.html`.

### A. Version loader — `e2e/harness/vendor-versions.mjs`

Given a version list, materialize each version's `refold.js` into `e2e/harness/vendor/<id>.cjs`.
Default source is **`git show` of the tag** — offline, exact shipped bytes, no network or registry:

```js
// for each entry: { id: "10.7.0", source: "ref:10.7.0" }  (also npm:<ver> / cdn:<ver> alternates)
//   ref:<tag>   → execFileSync("git", ["show", `${tag}:refold.js`])        → vendor/<id>.cjs
//   npm:<ver>   → npm pack @refoldai/refold-js@<ver>, extract package/refold.js  (proves the npm artifact)
//   cdn:<ver>   → fetch the jsdelivr URL                                    (network; post-publish only)
// writes e2e/harness/vendor/<id>.cjs and e2e/harness/vendor/manifest.json (the list the spec reads)
```

Run it from the Playwright `webServer` command, before `serve.mjs`, so the files exist when the
server starts:
```
command: "node e2e/harness/build.mjs && node e2e/harness/vendor-versions.mjs && node e2e/harness/serve.mjs"
```
`vendor/` is generated — gitignore it.

### B. Parameterized smoke page — `e2e/harness/version-smoke.html`

Loads whichever vendored bundle the query names, via the real consumer shim, and signals load/error.
This is the **browser-consumer path**, exercised per version:

```html
<!doctype html><meta charset="utf-8">
<script>var exports = {};</script>
<script>
  const bundle = new URLSearchParams(location.search).get("bundle");   // e.g. vendor/10.7.0.cjs
  const s = document.createElement("script");
  s.src = bundle;
  s.onload  = () => { window.__smoke = { loaded: true,  ctor: typeof (exports.Refold || window.Refold) }; };
  s.onerror = () => { window.__smoke = { loaded: false, error: "script load failed: " + bundle }; };
  document.head.appendChild(s);
</script>
```

### C. Spec + version list — `e2e/version-smoke.spec.ts` + `e2e/versions.ts`

`versions.ts` is the **single place that declares which versions to test and which checks each gets**
— this is how "the same tests need not run against every version" is expressed:

```ts
export const VERSIONS = [
  { id: "10.7.0",        source: "ref:10.7.0",        checks: ["load", "construct", "token"] },
  { id: "10.5.0",        source: "ref:10.5.0",        checks: ["load", "construct"] },
  { id: "10.9.0-beta.1", source: "ref:10.9.0-beta.1", checks: ["load", "construct", "token"] },
  // add/trim freely; each version opts into only the checks that make sense for it.
];
```

```ts
// version-smoke.spec.ts — deterministic, no secrets, no UAT
for (const v of VERSIONS) {
  test(`SDK ${v.id}: ${v.checks.join("+")}`, async ({ page }) => {
    await page.goto(`/version-smoke.html?bundle=vendor/${v.id}.cjs`);
    const smoke = await page.waitForFunction(() => window.__smoke).then(h => h.jsonValue());
    expect(smoke.loaded, smoke.error).toBe(true);
    if (v.checks.includes("construct"))
      expect(smoke.ctor).toBe("function");                              // exposes a constructor via the shim
    if (v.checks.includes("token"))
      await page.evaluate(() => { new (exports.Refold || window.Refold)({ token: "x" }); }); // in-memory only; no network
    // never pass a `code` — that fires the connect-code exchange (network).
  });
}
```

Runs on **chromium + webkit** in the existing `e2e-smoke` job → gates every PR.

---

## Supported-version floor

The one-page/one-shim approach holds for versions that are **CommonJS and expose `Refold` under the
`exports` shim** — i.e. the `@refoldai/refold-js` rebrand (**10.0.0+**). Pre-rebrand tags
(`cobalt`-era, different global/signature) are **out of scope**; don't put them in `versions.ts`.
Pick the floor explicitly; 10.0.0 is the natural one.

## Per-version checks — keep them shallow by default

The default smoke proves the two things that are *actually* version-specific at the consumer boundary:
**(1) the shipped bytes load under a raw `<script>` + shim, and (2) they expose a constructable
`Refold`.** That is already more than source e2e covers (source only ever runs the esbuild-IIFE
global). Deeper behavioural assertions per version are possible but usually redundant — the behaviour
is the same code the unit suite already tests at head. Add a deeper check to a version only when there
is a concrete reason.

## How this relates to the unit regression guards

Two complementary layers, no overlap:
- **`refold.test.mjs` `[regression vX]` guards** — "did we reintroduce an old *bug*", at the unit
  level, against *current* source. Free, deterministic, already in CI.
- **This version smoke** — "does each *shipped version* still load and construct as a browser consumer
  sees it", across *multiple pinned builds*. The capability this brief delivers.

---

## Do now, separately — resolve the `skills/refold-ui` phantom

Independent of versioning; a packaging-correctness decision for the repo owner.

**Verified.** `package.json` `files` lists `skills/refold-ui` and `CLAUDE.md:28` says the tarball ships
it, but the path **exists nowhere** (not on this branch, not on `origin/main`; only `.claude/skills/*`
exist). `npm pack` ships 5 files without it; the CI package check *permits* `skills/refold-ui/.+` but
doesn't *require* it, so the drift sits green.

**Decide, then act:**
- **(a) Not meant to ship (recommended):** drop `skills/refold-ui` from `files`, drop the
  `|skills\/refold-ui\/.+` branch from the CI `allowed` regex, correct `CLAUDE.md:28`.
- **(b) Meant to ship:** add the real content **and** add it to the CI *require*-set (not just `allowed`),
  e.g. require ≥1 `skills/refold-ui/*` entry.

**Acceptance:** `npm pack --dry-run`, `files`, `CLAUDE.md:28`, and the CI check all agree on one shipped
set, and the check *requires* every file meant to ship.

## Out of scope (with reasons)

- **Live multi-version matrix against UAT.** The *deterministic* multi-version smoke above is the
  requirement. Running the full connect suite against each version *live* adds backend-behaviour
  coverage that is byte-identical to what head's unit + source-e2e already exercise, and reintroduces
  the one real hazard: a single shared linked account means version A's `connect`/`disconnect` mutates
  state version B then observes (`concurrency: e2e-live-uat` serializes but can't isolate). Skip.
- **`SDK_SOURCE` parametrization of `build.mjs`.** Not needed — the browser version path is a file-copy
  + shim load, not an esbuild rebuild. `build.mjs` stays untouched.
- **Nightly live run vs npm `latest`.** Optional later: one live run of the *existing* suite against the
  published `latest`, for UAT/provider drift on the released SDK. Reuses `e2e-live.yml`; lowest priority.
- **git-ref bisect harness (ad hoc).** The `ref:<tag>` loader above already is this — point `versions.ts`
  at the suspect tags when bisecting.

## Manual proof (~2 min, no code)

Confirm the whole mechanism — an old tag's exact bytes load under the shim and expose the constructor:

```bash
git show 10.5.0:refold.js > /tmp/refold-10.5.0.cjs
```
```html
<!-- open a throwaway page next to that file -->
<script>var exports = {};</script>
<script src="/tmp/refold-10.5.0.cjs"></script>
<script>console.log(typeof exports.Refold);  // expect "function"</script>
```

Green on a couple of tags confirms the loader + page + shim approach; the rest is wiring the vendor
step, the spec, and the version list.
