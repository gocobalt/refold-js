import { test, expect, type Page } from "@playwright/test";
import { loadConfig } from "./harness/env";
import { mintSessionToken, isConnected, disconnect } from "./harness/refold-admin";

/**
 * DEV-7914 — Other connect types (cases 13–15), against QA-controlled credentials, so no interactive
 * consent/OTP:
 *   13 — Auth0, a client-credentials (M2M) connector (exposed to the SDK as keybased; the
 *        client_credentials grant runs server-side) → connects with no popup.
 *   14 — Monday, a key-based connector (field api_token).
 *   15 — depends on the DEV-7912 SDK fix.
 */
const cfg = loadConfig();
const MONDAY_API_KEY = process.env.MONDAY_API_KEY;

/** Auth0 M2M credentials from e2e/.env, normalised (scheme added, trailing slash trimmed). */
function auth0Payload(): Record<string, string> | undefined {
    const client_id = process.env.AUTH0_CLIENT_ID;
    const client_secret = process.env.AUTH0_CLIENT_SECRET;
    let base_url = process.env.AUTH0_BASE_URL || "";
    if (base_url && !/^https?:\/\//i.test(base_url)) base_url = "https://" + base_url;
    base_url = base_url.replace(/\/+$/, "");
    if (!client_id || !client_secret || !base_url) return undefined;
    return { client_id, client_secret, base_url };
}

type Outcome = { ok: true; value: boolean } | { ok: false; status?: number; code?: string; message: string };

async function connectKeybased(page: Page, token: string, slug: string, payload: Record<string, string>): Promise<Outcome> {
    await page.goto(`/?baseUrl=${encodeURIComponent(cfg.baseURL)}&token=${encodeURIComponent(token)}`);
    return page.evaluate(async ({ slug, payload }) => {
        const refold = (window as unknown as { __refold: { connect: (p: unknown) => Promise<boolean> } }).__refold;
        try { return { ok: true as const, value: await refold.connect({ slug, type: "keybased", payload }) }; }
        catch (e) {
            // The SDK throws the server's parsed error body ({ status_code, error, message, ... }).
            const err = e as { status_code?: number; error?: string; message?: string };
            return { ok: false as const, status: err?.status_code, code: err?.error, message: err?.message ?? JSON.stringify(e) };
        }
    }, { slug, payload });
}

test.describe("other connect types", () => {
    test.skip(!cfg.apiKey, "set REFOLD_API_KEY in e2e/.env");
    const AUTH0 = auth0Payload();

    test("13. client-credentials connector (Auth0) → no popup, result true, account active", async ({ page }) => {
        test.skip(!AUTH0, "set AUTH0_CLIENT_ID / AUTH0_CLIENT_SECRET / AUTH0_BASE_URL in e2e/.env");
        await disconnect(cfg, "auth0"); // clean slate
        let popupOpened = false;
        page.on("popup", () => { popupOpened = true; });
        const token = await mintSessionToken(cfg);
        const result = await connectKeybased(page, token, "auth0", AUTH0!);
        // Auth0 runs the client_credentials grant server-side: no browser popup, connects straight away.
        expect(result).toEqual({ ok: true, value: true });
        expect(popupOpened, "a popup opened for a client-credentials connect").toBe(false);
        await expect.poll(() => isConnected(cfg, "auth0"), { timeout: 15_000, intervals: [1000, 2000] }).toBe(true);
    });

    test("14a. key-based with bad credentials → the server's error reaches the page", async ({ page }) => {
        const token = await mintSessionToken(cfg);
        const result = await connectKeybased(page, token, "monday", { api_token: "invalid-token-xxxxxxxx" });
        // Must be the server's credential REJECTION (a 4xx), not merely that something threw — a 5xx,
        // a renamed slug, or a network error must not pass as "bad credentials".
        expect(result.ok, `expected a rejection, got ${JSON.stringify(result)}`).toBe(false);
        if (!result.ok) {
            expect(result.status, `expected a 4xx credential error, got ${JSON.stringify(result)}`).toBeGreaterThanOrEqual(400);
            expect(result.status!).toBeLessThan(500);
        }
    });

    test("14b. key-based with valid credentials → true and the account is active", async ({ page }) => {
        test.skip(!MONDAY_API_KEY, "set MONDAY_API_KEY in e2e/.env to run the valid-credentials half");
        await disconnect(cfg, "monday"); // clean slate
        const token = await mintSessionToken(cfg);
        const result = await connectKeybased(page, token, "monday", { api_token: MONDAY_API_KEY! });
        expect(result).toEqual({ ok: true, value: true });
        await expect.poll(() => isConnected(cfg, "monday"), { timeout: 15_000, intervals: [1000, 2000] }).toBe(true);
    });

    test.afterAll(async () => { await disconnect(cfg, "monday"); await disconnect(cfg, "auth0"); });

    // DEV-7912 (PR #28) routing fix: an explicit connector auth type with no payload is key-based,
    // so connect() must POST to /save — which answers an auth-type-specific error — instead of the
    // oauth /integrate path, whose error ("not an oauth2 profile") misleads. No UAT app returns a
    // clean 4xx "missing credentials" for an empty key-based save (the server answers 404 for a
    // missing profile, 500 for an external health check, or even 200), so this asserts the behaviour
    // the fix actually owns — the ROUTE taken and that the surfaced error names the real auth type —
    // rather than a brittle status. A main build (no fix) takes /integrate and fails this. [needs DEV-7912]
    test("15. explicit key-based type with no payload routes to /save and surfaces the key-based error, not an oauth2 one [needs DEV-7912]", async ({ page }) => {
        const slug = "snowflake"; // key-based app whose default profile is not api_key → /save answers a clear api_key-specific error
        const token = await mintSessionToken(cfg);

        const hits: string[] = [];
        await page.route("**/api/v2/app/*/save", async (route) => { hits.push("save"); await route.continue(); });
        await page.route("**/api/v1/*/integrate", async (route) => { hits.push("integrate"); await route.continue(); });

        await page.goto(`/?baseUrl=${encodeURIComponent(cfg.baseURL)}&token=${encodeURIComponent(token)}`);
        const result = await page.evaluate(async (slug) => {
            const refold = (window as unknown as { __refold: { connect: (p: unknown) => Promise<boolean> } }).__refold;
            try { return { ok: true as const, value: await refold.connect({ slug, type: "api_key" }) }; }
            catch (e) {
                const err = e as { status_code?: number; error?: string; message?: string };
                return { ok: false as const, status: err?.status_code, code: err?.error, message: err?.message ?? JSON.stringify(e) };
            }
        }, slug);

        // The fix: key-based routing (/save), never the oauth /integrate path.
        expect(hits, "connect must POST to /save").toContain("save");
        expect(hits, "connect must NOT take the oauth /integrate path").not.toContain("integrate");
        // The surfaced error is the key-based one (names the explicit auth type), not an oauth2 error.
        expect(result.ok, `expected a rejection, got ${JSON.stringify(result)}`).toBe(false);
        if (!result.ok) {
            expect(result.message ?? "", `error should name the key-based auth type: ${JSON.stringify(result)}`).toMatch(/api_key/i);
            expect(result.message ?? "").not.toMatch(/oauth2/i);
        }
    });
});
