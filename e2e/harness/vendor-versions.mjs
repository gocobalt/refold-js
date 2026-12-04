// Materialises each pinned SDK version's refold.js into e2e/harness/vendor/<id>.js so the
// version-smoke page can load it with a raw <script> + the `var exports = {}` shim — the real
// browser-consumer path. serve.mjs only serves e2e/harness/, so every version must be copied in
// here (it cannot `../../`-reach repo-root or anywhere above the served dir). Default source is
// `git show <tag>:refold.js` — offline, the exact shipped bytes. Generated; vendor/ is gitignored.
//
// Source kinds (per entry in versions.json):
//   workspace  → repo-root refold.js (current HEAD's committed build)
//   ref:<tag>  → git show <tag>:refold.js            (offline, deterministic)
//   npm:<ver>  → npm pack @refoldai/refold-js@<ver>  (proves the registry artifact; needs network)
//   cdn:<ver>  → reserved for live/post-publish only (needs network; not used in the smoke)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url)); // repo root
const harness = join(root, "e2e", "harness");
const vendorDir = join(harness, "vendor");
const versions = JSON.parse(readFileSync(join(harness, "versions.json"), "utf8"));

function bytesFor({ id, source }) {
    if (source === "workspace") return readFileSync(join(root, "refold.js"));

    const sep = source.indexOf(":");
    const kind = sep === -1 ? source : source.slice(0, sep);
    const ref = sep === -1 ? "" : source.slice(sep + 1);

    if (kind === "ref") {
        try {
            return execFileSync("git", ["show", `${ref}:refold.js`], { cwd: root, maxBuffer: 16 * 1024 * 1024 });
        } catch {
            throw new Error(`vendor ${id}: cannot read refold.js at git tag '${ref}'. Fetch tags first ` +
                `(git fetch --tags, or actions/checkout with fetch-depth: 0).`);
        }
    }

    if (kind === "npm") {
        const dir = mkdtempSync(join(tmpdir(), "refold-npm-"));
        try {
            const out = execFileSync("npm", ["pack", `@refoldai/refold-js@${ref}`, "--json", "--pack-destination", dir],
                { cwd: dir, encoding: "utf8" });
            const filename = JSON.parse(out)[0].filename;
            execFileSync("tar", ["-xzf", filename, "-C", dir], { cwd: dir });
            return readFileSync(join(dir, "package", "refold.js"));
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }

    if (kind === "cdn") {
        throw new Error(`vendor ${id}: cdn source is for live/post-publish only and needs network; ` +
            `it is not used in the deterministic smoke — use ref: or npm:.`);
    }

    throw new Error(`vendor ${id}: unknown source '${source}'`);
}

rmSync(vendorDir, { recursive: true, force: true });
mkdirSync(vendorDir, { recursive: true });
for (const v of versions) {
    writeFileSync(join(vendorDir, `${v.id}.js`), bytesFor(v));
    console.log(`vendored ${v.id} (${v.source}) → e2e/harness/vendor/${v.id}.js`);
}
console.log(`vendored ${versions.length} version(s).`);
