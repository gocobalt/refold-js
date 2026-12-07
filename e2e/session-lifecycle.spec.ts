import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import { cfg, SLUG, ATLASSIAN_STATE, connectWithConsent } from "./harness/consent";
import { disconnectAll, connectionsOf, isConnected, mintSessionToken, mintConnectCode, exchangeConnectCode } from "./harness/refold-admin";

/**
 * DEV-7914 — Session and lifecycle (cases 19–22).
 *   19 (connect-code) and 20 (getToken 401-retry) are credential-only: no provider consent, so they
 *      run on REFOLD_API_KEY alone, in their own describe block below.
 *   21 is real Jira consent (bring-your-own OAuth app auth profile; RUN_CONSENT=1 + storageState).
 *   22 stays fixme — see its note.
 */
const stateExists = fs.existsSync(ATLASSIAN_STATE);

const enc = encodeURIComponent;

/** Force the SDK to use its bearer (exchanging a connect code if given one) via a real authenticated call. */
async function exchangeOutcome(page: Page): Promise<{ ok: true } | { ok: false; status?: number; code?: string; message?: string }> {
    return page.evaluate(async () => {
        const refold = (window as unknown as { __refold: { getApp: () => Promise<unknown> } }).__refold;
        try { await refold.getApp(); return { ok: true as const }; }
        catch (e) {
            const err = e as { status_code?: number; error?: string; message?: string };
            return { ok: false as const, status: err?.status_code, code: err?.error, message: err?.message ?? JSON.stringify(e) };
        }
    });
}

test.describe("session and lifecycle (connect code & getToken)", () => {
    test.skip(!cfg.apiKey, "set REFOLD_API_KEY in e2e/.env");

    test("19. a spent connect code surfaces a clear error; a second tab sharing a code fails cleanly", async ({ page, context }) => {
        // Part A — a code spent out-of-band, then handed to the SDK via ?code=, must not exchange.
        const spent = await mintConnectCode(cfg);
        await exchangeConnectCode(cfg, spent); // burn it first
        await page.goto(`/?baseUrl=${enc(cfg.baseURL)}&code=${enc(spent)}`);
        const reused = await exchangeOutcome(page);
        expect(reused.ok, `a spent code must not exchange: ${JSON.stringify(reused)}`).toBe(false);
        if (!reused.ok) expect(reused.message ?? "", "error should name the spent/expired link").toMatch(/expired|already used|used/i);

        // Part B — a fresh code opened in two tabs: the server spends it once, so the second tab loses.
        const fresh = await mintConnectCode(cfg);
        const url = `/?baseUrl=${enc(cfg.baseURL)}&code=${enc(fresh)}`;
        await page.goto(url);
        const first = await exchangeOutcome(page);
        expect(first.ok, `the first tab should win the code: ${JSON.stringify(first)}`).toBe(true);

        const tab2 = await context.newPage();
        await tab2.goto(url);
        const second = await exchangeOutcome(tab2);
        expect(second.ok, `the second tab should fail cleanly: ${JSON.stringify(second)}`).toBe(false);
        if (!second.ok) expect(second.message ?? "").toMatch(/expired|already used|used/i);
        await tab2.close();
    });

    test("20. getToken whose first token is rejected 401 → the retry fetches a fresh token and the call succeeds", async ({ page }) => {
        // A valid session token for getToken's second answer; the first is a dead token the server 401s.
        const good = await mintSessionToken(cfg);
        await page.goto(`/?baseUrl=${enc(cfg.baseURL)}`); // load the SDK global; this instance is unused

        const outcome = await page.evaluate(async ({ baseUrl, badToken, goodToken }) => {
            const { Refold } = (window as unknown as { RefoldSDK: { Refold: new (o: unknown) => { getApp: () => Promise<unknown> } } }).RefoldSDK;
            // getToken hands back the dead token first, then the live one — exactly what a backend does
            // after the first has been revoked. A long expires_in keeps the refresh timer out of the way,
            // so the ONLY refresh is the one the 401 triggers.
            const queue = [badToken, goodToken];
            let last = goodToken;
            const refold = new Refold({
                baseUrl,
                getToken: async () => ({ access_token: queue.length ? (last = queue.shift()!) : last, expires_in: 3600 }),
            });
            try { await refold.getApp(); return { ok: true as const }; }
            catch (e) {
                const err = e as { status_code?: number; message?: string };
                return { ok: false as const, status: err?.status_code, message: err?.message ?? JSON.stringify(e) };
            }
        }, { baseUrl: cfg.baseURL, badToken: "revoked-token-dev7914", goodToken: good });

        expect(outcome.ok, `the 401 retry with a fresh token should succeed: ${JSON.stringify(outcome)}`).toBe(true);
    });
});

test.describe("session and lifecycle (Jira)", () => {
    test.skip(!process.env.RUN_CONSENT || !stateExists || !cfg.apiKey, "set RUN_CONSENT=1, REFOLD_API_KEY, and run `--project=login` first");
    test.use({ storageState: stateExists ? ATLASSIAN_STATE : undefined });

    test.beforeEach(async () => { await disconnectAll(cfg, SLUG); });
    test.afterAll(async () => { await disconnectAll(cfg, SLUG); });

    test("21. disconnect removes the account; reconnecting works", async ({ page }) => {
        test.setTimeout(150_000);
        expect(await connectWithConsent(page)).toEqual({ ok: true, value: true });
        const id = (await connectionsOf(cfg, SLUG))[0]?.connection_id;
        expect(id, "no connection_id after connect").toBeTruthy();

        // Disconnect via the SDK (a multi-auth app needs the connectionId).
        const token = await mintSessionToken(cfg);
        await page.goto(`/?baseUrl=${encodeURIComponent(cfg.baseURL)}&token=${encodeURIComponent(token)}`);
        await page.evaluate(({ slug, id }) => {
            const w = window as unknown as { __refold: { disconnect: (s: string, t: undefined, o: { connectionId: string }) => Promise<unknown> } };
            return w.__refold.disconnect(slug, undefined, { connectionId: id }); // let a failed disconnect surface the server error
        }, { slug: SLUG, id: id as string });
        expect(await isConnected(cfg, SLUG), "account should be gone after disconnect").toBe(false);

        // Reconnecting works.
        expect(await connectWithConsent(page)).toEqual({ ok: true, value: true });
        expect(await isConnected(cfg, SLUG)).toBe(true);
    });

    // Not reproducible on UAT with the apps + credentials available: the "already connected through a
    // different auth type → 409" needs an app that holds two connectable auth profiles. The dual-type
    // apps here either permit both types (monday, multi-auth: a second type just 404s "no oauth2
    // profile") or have only one profile configured, so a second-type attempt 404s rather than 409.
    // Needs an app provisioned with two connectable auth profiles whose second connect conflicts.
    test.fixme("22. connector already connected through a different auth type → 409 reaches the page", async () => {});
});
