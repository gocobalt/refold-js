import { test, expect, type Page } from "@playwright/test";
import { cfg, SITE } from "./harness/consent";
import { mintConnectCode, mintSessionToken } from "./harness/refold-admin";

/**
 * DEV-7914 — Popup activation (cases 10–12). Runs on WebKit/Safari too (playwright.config.ts) — popup
 * and user-gesture rules differ there.
 *
 * Caveat shared by all three: under Playwright a gesture-less `window.open` is NOT blocked (see case
 * 12), and the SDK awaits `/integrate` before `window.open`, so the popup opens regardless of whether
 * the click's user-gesture survived. So 10 and 11 assert the part that IS observable and valuable —
 * that the flow reaches the provider authorize popup — rather than "a blocked open would have failed".
 */
const site = SITE || "acme-qa-test"; // any site_name yields an authorize URL; the real one matters only for consent

/** Kick off the connect in the page and return the provider authorize popup it opens. */
async function expectAuthorizePopup(page: Page, startConnect: () => Promise<unknown>): Promise<Page> {
    const [popup] = await Promise.all([
        page.waitForEvent("popup", { timeout: 20_000 }),
        startConnect(),
    ]);
    expect(popup, "the connect flow should reach the provider authorize popup").toBeTruthy();
    return popup;
}

test.describe("popup activation", () => {
    test.skip(!cfg.apiKey, "set REFOLD_API_KEY in e2e/.env");

    test("10. a page opened from a /connect/<code> link reaches the authorize popup on Connect", async ({ page }) => {
        // A fresh connect code is exchanged for a session token when the SDK is constructed (the harness
        // passes ?code= into `new Refold({ code })`). Driving the oauth flow then reaches the provider
        // authorize popup — proving the code → token → /integrate → popup chain end to end.
        const code = await mintConnectCode(cfg);
        await page.goto(`/?baseUrl=${encodeURIComponent(cfg.baseURL)}&code=${encodeURIComponent(code)}&slug=jira`);

        const popup = await expectAuthorizePopup(page, () =>
            page.evaluate((site) => {
                const refold = (window as unknown as { __refold: { connect: (p: unknown) => Promise<boolean> } }).__refold;
                // Short timeout: we only need the popup to open; the SDK then times out and resolves false.
                return refold.connect({ slug: "jira", type: "oauth2", payload: { site_name: site }, timeout: 2500 }).catch(() => undefined);
            }, site));

        expect(popup.url(), "the popup should be the provider authorize URL").toMatch(/^https:\/\//);
        await popup.close().catch(() => { /* already closed by autoClose */ });
    });

    test("11. a getToken page idle past its token's short expiry still reaches the authorize popup", async ({ page }) => {
        // Build a getToken-based SDK whose token claims a 2s life, so the SDK's background refresh runs
        // while the page sits idle. After idling past that, Connect must still reach the popup — i.e. the
        // idle refresh kept a usable token and didn't wedge the connect path (no GET_TOKEN_FAILED).
        const token = await mintSessionToken(cfg);
        await page.goto(`/?baseUrl=${encodeURIComponent(cfg.baseURL)}`); // load the SDK global; the URL instance is unused

        const popup = await expectAuthorizePopup(page, () =>
            page.evaluate(async ({ baseUrl, token, site }) => {
                const { Refold } = (window as unknown as { RefoldSDK: { Refold: new (o: unknown) => { connect: (p: unknown) => Promise<boolean> } } }).RefoldSDK;
                const refold = new Refold({ baseUrl, getToken: async () => ({ access_token: token, expires_in: 2 }) });
                await new Promise((r) => setTimeout(r, 3500)); // idle past the 2s expiry → background refresh fires
                return refold.connect({ slug: "jira", type: "oauth2", payload: { site_name: site }, timeout: 2500 }).catch(() => undefined);
            }, { baseUrl: cfg.baseURL, token, site }));

        expect(popup.url()).toMatch(/^https:\/\//);
        await popup.close().catch(() => { /* already closed by autoClose */ });
    });

    // NOTE: not reproducible under Playwright as-is. A gesture-less window.open is NOT blocked here —
    // Playwright returns a real popup handle, so connect() proceeds to polling instead of raising
    // POPUP_BLOCKED (confirmed live: the test hit the wait timeout, not the error). The SDK's own
    // "window.open returns null → POPUP_BLOCKED" mapping is covered by the DEV-7913 unit test. Revisit
    // if we add a popup-blocking browser context.
    test.fixme("12. connect() called with no click (no user gesture) → POPUP_BLOCKED", async () => {});
});
