import { test, expect } from "@playwright/test";
import rawVersions from "./harness/versions.json";

/**
 * Multi-version smoke (see e2e/VERSION-TESTING-STRATEGY.md). Each pinned SDK version is vendored
 * into e2e/harness/vendor/<id>.js by vendor-versions.mjs (run from the Playwright webServer
 * command), then loaded here through the real browser-consumer path: a raw <script> + the
 * `var exports = {}` shim, reaching exports.Refold. Deterministic, no secrets, no UAT — runs in
 * the no-secrets e2e-smoke CI job. `checks` in versions.json selects what runs per version, so the
 * suite need not be identical across versions.
 */
type Check = "load" | "construct";
type Version = { id: string; source: string; checks: Check[] };

const VERSIONS = rawVersions as unknown as Version[];

for (const v of VERSIONS) {
    test(`SDK ${v.id}: ${v.checks.join("+")}`, async ({ page }) => {
        await page.goto(`/version-smoke.html?bundle=vendor/${v.id}.js`);

        const smoke = await page
            .waitForFunction(() => (window as unknown as { __smoke?: unknown }).__smoke, null, { timeout: 15_000 })
            .then((h) => h.jsonValue() as Promise<{ loaded: boolean; ctor?: string; error?: string }>);

        // Every version must at least load under the shim.
        expect(smoke.loaded, smoke.error ?? "bundle did not load").toBe(true);

        if (v.checks.includes("load"))
            expect(smoke.ctor, "exports.Refold is a constructor under the shim").toBe("function");

        if (v.checks.includes("construct"))
            // In-memory only: a bare `token` never triggers network. Never pass `code`/`getToken` here.
            await page.evaluate(() => {
                new (window as unknown as { exports: { Refold: new (o: unknown) => unknown } }).exports.Refold({ token: "x" });
            });
    });
}
