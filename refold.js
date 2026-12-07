"use strict";
/// <reference lib="es2021.weakref" />
/**
 * Refold Frontend SDK
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Refold = exports.GrantType = exports.AuthStatus = exports.ConnectorAuthType = exports.AuthType = void 0;
var AuthType;
(function (AuthType) {
    AuthType["OAuth2"] = "oauth2";
    AuthType["KeyBased"] = "keybased";
})(AuthType || (exports.AuthType = AuthType = {}));
/**
 * The auth types a universal connector can offer, as keyed in
 * {@link Application.auth_type_options}. A native application is only ever an
 * {@link AuthType}; a connector names its own and may support several, so the caller has
 * to say which one it is submitting.
 */
var ConnectorAuthType;
(function (ConnectorAuthType) {
    ConnectorAuthType["OAuth2"] = "oauth2";
    ConnectorAuthType["ApiKey"] = "api_key";
    ConnectorAuthType["BasicAuth"] = "basic_auth";
    ConnectorAuthType["BearerToken"] = "bearer_token";
    ConnectorAuthType["OAuth1"] = "oauth1";
    ConnectorAuthType["NoAuth"] = "noauth";
})(ConnectorAuthType || (exports.ConnectorAuthType = ConnectorAuthType = {}));
var AuthStatus;
(function (AuthStatus) {
    AuthStatus["Active"] = "active";
    AuthStatus["Expired"] = "expired";
})(AuthStatus || (exports.AuthStatus = AuthStatus = {}));
/** The OAuth grant an application uses. Absent ⇒ {@link GrantType.AuthorizationCode}. */
var GrantType;
(function (GrantType) {
    GrantType["AuthorizationCode"] = "authorization_code";
    GrantType["AuthorizationCodePKCE"] = "authorization_code_pkce";
    GrantType["ClientCredentials"] = "client_credentials";
})(GrantType || (exports.GrantType = GrantType = {}));
/** How often, in milliseconds, connection status is polled during authentication. */
const POLL_INTERVAL = 3e3;
/** How long, in milliseconds, polling continues after the wait times out, since the connection may complete moments later. */
const POLL_GRACE = 6e3;
/**
 * Identifies this page's claim on a connect code to the exchange. Not a secret — it only proves a
 * retry comes from the same caller — but there is no point emitting a guessable one, so an
 * environment without crypto gets nothing and forgoes the retry instead.
 */
const randomId = () => {
    const c = globalThis.crypto;
    if (typeof (c === null || c === void 0 ? void 0 : c.randomUUID) === "function")
        return c.randomUUID();
    if (typeof (c === null || c === void 0 ? void 0 : c.getRandomValues) === "function") {
        return Array.from(c.getRandomValues(new Uint8Array(16)), b => (b + 0x100).toString(16).slice(1)).join("");
    }
    return undefined;
};
/**
 * Connect-code exchanges for this page, by API and code. A code is spendable once, so it is
 * exchanged once per page rather than once per instance — an app that builds a new `Refold` per
 * call or per render would otherwise spend it on the first and fail on every later one. Held in
 * memory only, like the token.
 */
const exchanges = new Map();
/** How long before a `getToken` token expires, in milliseconds, the SDK starts fetching the next one. */
const TOKEN_REFRESH_MARGIN = 60e3;
/** The longest delay `setTimeout` honours; a longer one fires at once. */
const MAX_TIMER_DELAY = Math.pow(2, 31) - 1;
/** The number of consecutive polling failures tolerated before authentication is aborted. */
const MAX_POLL_FAILURES = 3;
/** The default maximum time, in milliseconds, to wait for authentication. */
const DEFAULT_CONNECT_TIMEOUT = 180e3;
/**
 * The connect body's non-credential keys. They sit alongside the credentials rather than
 * nested, because the server reads every other key as a credential.
 */
const connectTarget = (params) => (Object.assign(Object.assign(Object.assign(Object.assign({}, (params.authProfileId ? { auth_profile_id: params.authProfileId } : {})), (params.connectionId ? { connection_id: params.connectionId } : {})), (params.userDefinedFields ? { user_defined_fields: params.userDefinedFields } : {})), (params.preRequisiteFields ? { pre_requisite_fields: params.preRequisiteFields } : {})));
class Refold {
    /**
     * Refold Frontend SDK
     * @param {Object} options The options to configure the Refold SDK.
     * @param {String} [options.code] The single-use code from a connect URL.
     * @param {String} [options.token] The session token.
     * @param {Function} [options.getToken] Fetches a token from your backend, initially and whenever the current one expires.
     * @param {String} [options.baseUrl=https://app.refold.ai] The base URL of the Refold API.
     */
    constructor(options = {}) {
        /** When the token expires, in epoch milliseconds. `Infinity` when its lifetime is unknown. */
        this.tokenExpiresAt = Infinity;
        this.baseUrl = (options.baseUrl
            ? /^https?:\/\//.test(options.baseUrl)
                ? options.baseUrl
                : "https://" + options.baseUrl
            : "https://app.refold.ai")
            // Strip trailing slashes so `baseUrl: "https://host/"` never yields `https://host//api/...`,
            // which a strict proxy or router can 404.
            .replace(/\/+$/, "");
        this.token = options.token || "";
        this.getToken = options.getToken;
        // A callback can always fetch a fresh token, so it supersedes a code that is spent once.
        this.code = this.getToken ? "" : options.code || "";
        if (!this.token && (this.getToken || this.code)) {
            // Fetched up front, not on the first call. `connect()` opens a popup immediately
            // after its request, and browsers drop user activation across a network round-trip —
            // a fetch in that path gets the popup blocked. Failures are swallowed here and
            // resurfaced on the call that actually needs the token.
            void (this.getToken ? this.refreshToken() : this.startExchange()).catch(() => undefined);
        }
    }
    /**
     * The `Authorization` header every request carries. A code's session token comes from the
     * exchange the constructor started, and is held in memory only, so it never reaches the URL,
     * storage or anywhere else the page can leak it.
     * @private
     */
    bearer() {
        return __awaiter(this, void 0, void 0, function* () {
            if (this.getToken) {
                if (!this.token || Date.now() >= this.tokenExpiresAt) {
                    yield this.refreshToken();
                }
                else if (Date.now() >= this.tokenExpiresAt - TOKEN_REFRESH_MARGIN) {
                    // Still valid, so this request goes out with it while the next one is fetched:
                    // waiting here would put a round-trip between a click and connect()'s popup.
                    void this.refreshToken().catch(() => undefined);
                }
            }
            else if (!this.token && this.code) {
                this.token = yield this.startExchange();
            }
            return `Bearer ${this.token}`;
        });
    }
    /**
     * Replaces the token with one from `getToken`. Callers that overlap share one call, so a burst
     * of requests, or of 401s, asks your backend once. A failure is not kept, so the next request
     * asks again.
     * @private
     */
    refreshToken() {
        var _a;
        (_a = this.tokenRequest) !== null && _a !== void 0 ? _a : (this.tokenRequest = this.fetchToken().then(() => {
            this.tokenRequest = undefined;
        }, (error) => {
            this.tokenRequest = undefined;
            throw error;
        }));
        return this.tokenRequest;
    }
    /** @private */
    fetchToken() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const token = yield ((_a = this.getToken) === null || _a === void 0 ? void 0 : _a.call(this));
            if (!(token === null || token === void 0 ? void 0 : token.access_token)) {
                throw Object.assign(new Error("getToken() resolved without an access_token."), { code: "GET_TOKEN_FAILED" });
            }
            this.token = token.access_token;
            this.tokenExpiresAt = token.expires_in ? Date.now() + token.expires_in * 1e3 : Infinity;
            this.scheduleTokenRefresh(token.expires_in);
        });
    }
    /**
     * Fetches the next token before this one expires, whether or not the page makes a request, so
     * a page left idle past expiry doesn't put a `getToken` round-trip in `connect()`'s click path.
     * The timer holds the instance weakly: an app that drops it stops the refreshes instead of
     * keeping it alive. A failed refresh is left to the next request.
     * @private
     */
    scheduleTokenRefresh(expiresInSeconds) {
        var _a, _b;
        clearTimeout(this.tokenRefreshTimer);
        if (!expiresInSeconds || typeof WeakRef !== "function")
            return;
        const lifetimeMs = expiresInSeconds * 1e3;
        const instance = new WeakRef(this);
        this.tokenRefreshTimer = setTimeout(() => {
            var _a;
            void ((_a = instance.deref()) === null || _a === void 0 ? void 0 : _a.refreshToken().catch(() => undefined));
        }, Math.min(Math.max(lifetimeMs - TOKEN_REFRESH_MARGIN, lifetimeMs / 2), MAX_TIMER_DELAY));
        // In Node, a pending refresh must not keep the process from exiting.
        (_b = (_a = this.tokenRefreshTimer).unref) === null || _b === void 0 ? void 0 : _b.call(_a);
    }
    /**
     * `fetch` for every authenticated request. With `getToken`, a request rejected with 401 is sent
     * once more with a new token, since the one it carried may have expired or been revoked.
     * @private
     */
    request(url, init) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield fetch(url, init);
            if (res.status !== 401 || !this.getToken)
                return res;
            // Another request's 401 may already have replaced the token this one carried.
            if (init.headers.authorization === `Bearer ${this.token}`)
                yield this.refreshToken();
            return fetch(url, Object.assign(Object.assign({}, init), { headers: Object.assign(Object.assign({}, init.headers), { authorization: `Bearer ${this.token}` }) }));
        });
    }
    /**
     * The page's one exchange of this code, shared by every call and every instance given it, so
     * none of them races another to spend it. A failure is not cached — a spent code fails again
     * anyway, while caching the rejection would let one network blip brick the page for good.
     * @private
     */
    startExchange() {
        var _a, _b;
        const key = `${this.baseUrl} ${this.code}`;
        // The claim id lets a request whose response never arrived be retried by us and only us,
        // so it is minted before the first attempt and kept across retries. Without a source of
        // randomness we send nothing rather than something guessable, and forgo the retry.
        const entry = (_a = exchanges.get(key)) !== null && _a !== void 0 ? _a : { claim: randomId() };
        exchanges.set(key, entry);
        (_b = entry.token) !== null && _b !== void 0 ? _b : (entry.token = this.exchangeCode(this.code, entry.claim).catch(error => {
            entry.token = undefined;
            throw error;
        }));
        return entry.token;
    }
    /**
     * Claims a connect code, which spends it. Unauthenticated by construction — possession of the
     * code is the credential, and the page holding it has nothing else to present.
     * @private
     */
    exchangeCode(code, claim_id) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield fetch(`${this.baseUrl}/api/v2/public/connect-code/exchange`, {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                },
                body: JSON.stringify({ code, claim_id }),
            });
            if (res.status >= 400 && res.status < 600) {
                // Not every failure is the API answering. A misconfigured gateway serves an HTML page,
                // and parsing that as JSON would surface "Unexpected token <" instead of the status.
                throw yield res.json().catch(() => Object.assign(new Error(`The connect code could not be exchanged (HTTP ${res.status}).`), { code: "EXCHANGE_FAILED", status: res.status }));
            }
            const data = yield res.json().catch(() => undefined);
            if (!(data === null || data === void 0 ? void 0 : data.token)) {
                throw Object.assign(new Error("The connect code exchange returned no session token."), { code: "EXCHANGE_FAILED", status: res.status });
            }
            return data.token;
        });
    }
    /**
     * Returns the org & customer details for the associated token.
     * @private
     * @returns {Promise<unknown>}
     */
    getAccountDetails() {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v3/org/basics`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return data;
        });
    }
    /**
     * Returns the org & customer details for the associated token.
     * @private
     * @returns {Promise<unknown>}
     */
    updateAccount(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/linked-account`, {
                method: "PUT",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify(Object.assign({}, payload)),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return data;
        });
    }
    /**
     * Returns the application details for the specified application, provided
     * the application is enabled in Refold. If no application is specified,
     * it returns all the enabled applications.
     * @param {String} [slug] The application slug.
     * @returns {Promise<Application | Application[]>} The application details.
     */
    getApp(slug) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/f-sdk/application${slug ? `/${slug}` : ""}`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return data;
        });
    }
    /**
     * Returns all the enabled apps.
     * @returns {Promise<Application[]>} The list of applications.
     */
    getApps() {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/f-sdk/application`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return data;
        });
    }
    /**
     * Starts the connect flow for the specified application against `/integrate`.
     *
     * Always a POST with the fields in the JSON body. The server decides what the
     * connect needs — it resolves the application's grant itself — and answers
     * either `auth_url` for a redirect grant or `connected` for a machine-to-machine
     * one. The caller cannot know which is wanted before asking: an application's
     * grant is not on the app object for every kind of application, so choosing the
     * transport client-side left connectors whose only grant is client_credentials
     * unconnectable — the GET carries no body, so their fields never arrived.
     *
     * A body also keeps a private key or client secret out of the URL, where query
     * strings reach access logs, proxy logs and browser history.
     * @private
     * @param {String} slug The application slug.
     * @param {Object.<string, string>} [params] The key value pairs of auth data.
     * @returns {Promise<{auth_url?: string, connected?: boolean}>} The server response.
     */
    integrate(slug, params) {
        return __awaiter(this, void 0, void 0, function* () {
            const url = `${this.baseUrl}/api/v1/${slug}/integrate`;
            const res = yield this.request(url, {
                method: "POST",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify(params !== null && params !== void 0 ? params : {}),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Handle OAuth for the specified application.
     * @private
     * @param params - The parameters for the OAuth flow.
     * @param params.slug - The application slug.
     * @param params.payload - The key value pairs of auth data.
     * @param params.autoClose - Whether to close the authentication window automatically once the connection succeeds or the wait times out. Defaults to `true`.
     * @param params.timeout - Maximum time in milliseconds to wait for authentication before giving up. Set to `0` to wait indefinitely. Defaults to 3 minutes.
     * @param params.signal - Signal used to give up on the authentication and resolve `false`.
     * @returns {Promise<Boolean>} Whether the user authenticated.
     */
    oauth(_a) {
        return __awaiter(this, arguments, void 0, function* ({ slug, payload, autoClose = true, timeout = DEFAULT_CONNECT_TIMEOUT, signal, authProfileId, connectionId, userDefinedFields, preRequisiteFields, }) {
            if (signal === null || signal === void 0 ? void 0 : signal.aborted)
                return false;
            // The connections held before this connect, which the success test below reads.
            // Awaited only after the window opens: a round-trip between the click and
            // `window.open` is what strict popup blockers reject. Failure falls back.
            const snapshotRequest = this.getApp(slug).catch(() => undefined);
            const data = yield this.integrate(slug, Object.assign(Object.assign({}, payload), connectTarget({ authProfileId, connectionId, userDefinedFields, preRequisiteFields })));
            // No auth_url ⇒ the server completed the connection without a redirect
            // (client-credentials / M2M); report the outcome it gives us. A response
            // with neither an auth_url nor a connection result is unexpected — surface
            // it rather than silently reporting failure.
            if (!data.auth_url) {
                if (typeof data.connected === "boolean")
                    return data.connected;
                throw Object.assign(new Error("The server returned neither an authentication URL nor a connection result."), { code: "UNEXPECTED_INTEGRATE_RESPONSE" });
            }
            const connectWindow = window.open(data.auth_url);
            if (!connectWindow) {
                throw Object.assign(new Error("The authentication window could not be opened. It may have been blocked by the browser."), { code: "POPUP_BLOCKED" });
            }
            const snapshot = yield snapshotRequest;
            const liveOAuthAccounts = (app) => {
                var _a;
                return ((_a = app === null || app === void 0 ? void 0 : app.connected_accounts) !== null && _a !== void 0 ? _a : []).filter(account => account.auth_type === AuthType.OAuth2 && account.status === AuthStatus.Active);
            };
            // `connectedAt` tracks the connection's last write, so re-authenticating an
            // existing connection changes its stamp without changing its id.
            const fingerprint = (account) => { var _a; return `${(_a = account.connection_id) !== null && _a !== void 0 ? _a : ""}|${account.connectedAt}`; };
            const baseline = new Set(liveOAuthAccounts(snapshot).map(fingerprint));
            /**
             * Whether the connection this call opened is live. Where an application holds
             * several, an account connected earlier would otherwise resolve the wait at once
             * and close the window mid-authentication, so the account has to be one the
             * snapshot did not already have live.
             */
            const isConnected = (app) => {
                if (!(app === null || app === void 0 ? void 0 : app.has_multi_auth_enabled) || !snapshot) {
                    return liveOAuthAccounts(app).length > 0;
                }
                return liveOAuthAccounts(app)
                    .filter(account => !connectionId || account.connection_id === connectionId)
                    .some(account => !baseline.has(fingerprint(account)));
            };
            return new Promise((resolve, reject) => {
                const startedAt = Date.now();
                let inFlight = false;
                let consecutiveFailures = 0;
                let firstFailure;
                let graceStartedAt;
                let handleTrusted;
                const stop = () => {
                    clearInterval(interval);
                    signal === null || signal === void 0 ? void 0 : signal.removeEventListener("abort", onAbort);
                };
                const onAbort = () => {
                    stop();
                    if (autoClose)
                        connectWindow.close();
                    resolve(false);
                };
                // keep checking connection status
                const interval = setInterval(() => {
                    // A provider serving any page in the auth chain with a `same-origin`
                    // Cross-Origin-Opener-Policy has it placed in a new browsing context
                    // group, discarding the context `window.open` returned: the handle
                    // then reports `closed` for a window that is still open, and
                    // `close()` on it is a no-op. Since that is indistinguishable from a
                    // genuine close, `closed` counts only once the handle has been seen
                    // alive — and as it never returns to `false`, this first reading
                    // settles the question for the whole run. The severing response
                    // arrives before the user can read the page it renders and close the
                    // window, so shortening POLL_INTERVAL narrows that margin.
                    handleTrusted !== null && handleTrusted !== void 0 ? handleTrusted : (handleTrusted = !connectWindow.closed);
                    const timedOut = timeout > 0 && Date.now() - startedAt >= timeout;
                    if ((handleTrusted && connectWindow.closed) || timedOut) {
                        // the connection may complete moments around the window closing
                        // or the wait timing out, so keep polling for a little longer
                        // before giving up
                        if (timedOut && autoClose)
                            connectWindow.close();
                        graceStartedAt !== null && graceStartedAt !== void 0 ? graceStartedAt : (graceStartedAt = Date.now());
                        if (Date.now() - graceStartedAt >= POLL_GRACE) {
                            stop();
                            resolve(false);
                            return;
                        }
                    }
                    // don't check the status again until the previous check settles
                    if (inFlight)
                        return;
                    inFlight = true;
                    this.getApp(slug)
                        .then(app => {
                        inFlight = false;
                        consecutiveFailures = 0;
                        firstFailure = undefined;
                        if (isConnected(app)) {
                            // close auth window
                            if (autoClose)
                                connectWindow.close();
                            stop();
                            resolve(true);
                        }
                    })
                        .catch(e => {
                        console.error(e);
                        inFlight = false;
                        // tolerate transient errors while the user authenticates
                        consecutiveFailures += 1;
                        firstFailure !== null && firstFailure !== void 0 ? firstFailure : (firstFailure = e);
                        if (consecutiveFailures >= MAX_POLL_FAILURES) {
                            stop();
                            reject(firstFailure);
                        }
                    });
                }, POLL_INTERVAL);
                signal === null || signal === void 0 ? void 0 : signal.addEventListener("abort", onAbort);
                // the signal may have been aborted while /integrate was in flight
                if (signal === null || signal === void 0 ? void 0 : signal.aborted)
                    onAbort();
            });
        });
    }
    /**
     * Save auth data for the specified keybased application.
     * @param params - The parameters for key-based auth.
     * @param params.slug - The application slug.
     * @param params.payload - The key value pairs of auth data.
     * @returns {Promise<Boolean>} Whether the auth data was saved successfully.
     */
    keybased(_a) {
        return __awaiter(this, arguments, void 0, function* ({ slug, payload, authType, authProfileId, connectionId, userDefinedFields, preRequisiteFields, }) {
            // A connector offering several key-based types needs to be told which one; the generic
            // `keybased` is not one of them, so it is not forwarded and an application's body stays
            // exactly the credentials it always was. A connector with a single key-based type has
            // it inferred server-side.
            const connectorAuthType = authType && authType !== AuthType.KeyBased ? authType : undefined;
            const res = yield this.request(`${this.baseUrl}/api/v2/app/${slug}/save`, {
                method: "POST",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify(Object.assign(Object.assign(Object.assign({}, payload), (connectorAuthType ? { auth_type: connectorAuthType } : {})), connectTarget({ authProfileId, connectionId, userDefinedFields, preRequisiteFields }))),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return data.success;
        });
    }
    /**
     * Connects the specified application using the provided authentication type and optional auth data.
     * @param params - The parameters for connecting the application.
     * @param params.slug - The application slug.
     * @param params.type - The authentication type to use. If not provided, it defaults to `keybased` if payload is provided, otherwise `oauth2`.
     * @param params.payload - key-value pairs of authentication data required for the specified auth type.
     * @param params.grantType - The application's OAuth grant. Pass {@link GrantType.ClientCredentials} for machine-to-machine connectors (fields are submitted to the server, no window opens). Omit for redirect grants.
     * @param params.autoClose - Whether to close the authentication window automatically once the connection succeeds or the wait times out. If not provided, it defaults to `true`.
     * @param params.timeout - Maximum time in milliseconds to wait for authentication before giving up. Only applicable to the OAuth2 flow. Set to `0` to wait indefinitely. If not provided, it defaults to 3 minutes.
     * @param params.signal - Signal used to give up on an in-progress OAuth2 authentication, resolving the returned promise `false`. Providers that sever the authentication window's handle make an abandoned flow undetectable, so this is the only way to end such a wait before the `timeout`.
     * @param params.authProfileId - The credential set to connect with, for an application offering several.
     * @param params.connectionId - An existing connection to re-authenticate rather than opening a new one.
     * @param params.userDefinedFields - Caller metadata to store against the connection.
     * @param params.preRequisiteFields - Values the application requires before connecting.
     * @returns A promise that resolves to true if the connection was successful, otherwise false.
     * @throws Throws an error if the authentication type is invalid or the connection fails.
     */
    connect(_a) {
        return __awaiter(this, arguments, void 0, function* ({ slug, type, payload, grantType, autoClose = true, timeout = DEFAULT_CONNECT_TIMEOUT, signal, authProfileId, connectionId, userDefinedFields, preRequisiteFields, }) {
            const target = { authProfileId, connectionId, userDefinedFields, preRequisiteFields };
            switch (type) {
                case AuthType.OAuth2:
                    return this.oauth(Object.assign({ slug, payload, grantType, autoClose, timeout, signal }, target));
                case AuthType.KeyBased:
                    return this.keybased(Object.assign({ slug, payload, authType: type }, target));
                default:
                    // client-credentials (M2M) is OAuth2 but carries a payload, so it
                    // must not be mistaken for a key-based connect.
                    if (grantType === GrantType.ClientCredentials)
                        return this.oauth(Object.assign({ slug, payload, grantType, autoClose, timeout, signal }, target));
                    // An explicit connector auth type (api_key / basic_auth / bearer_token / oauth1) is
                    // key-based even with no payload: route it to /save so the server answers a clear
                    // "missing credentials" error, not a misleading "oauth2 not supported" 400 from
                    // /integrate. Only a bare connect with neither type nor payload is a redirect OAuth.
                    if (type || payload)
                        return this.keybased(Object.assign({ slug, payload, authType: type }, target));
                    return this.oauth(Object.assign({ slug, grantType, autoClose, timeout, signal }, target));
            }
        });
    }
    /**
     * Disconnect the specified application and remove any associated data from Refold.
     * @param {String} slug The application slug.
     * @param {AuthType} [type] The authentication type to use. If not provided, it'll remove all the connected accounts.
     * @param {ConnectionScoped} [opts] Names the connection to revoke. Required where the
     *   application holds more than one; the server answers 400 rather than choosing.
     * @returns {Promise<unknown>}
     */
    disconnect(slug_1, type_1) {
        return __awaiter(this, arguments, void 0, function* (slug, type, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v1/linked-acc/integration/${slug}${this.query({ auth_type: type, connection_id: opts.connectionId })}`, {
                method: "DELETE",
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the specified config, or creates one if it doesn't exist.
     * @param {ConfigPayload} payload The payload object for config.
     * @returns {Promise<Config>} The specified config.
     */
    config(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/f-sdk/config`, {
                method: "POST",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify(Object.assign(Object.assign({}, payload), { labels: payload.labels || [] })),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Builds an encoded query string from the params that have a value, `?` included.
     * Empty when none do.
     * @private
     */
    query(params) {
        const search = new URLSearchParams();
        for (const key of Object.keys(params)) {
            const value = params[key];
            if (value !== undefined && value !== "")
                search.append(key, value);
        }
        const qs = search.toString();
        return qs ? `?${qs}` : "";
    }
    /**
     * Returns the configs created for the specified application.
     * @param {String} slug The application slug.
     * @param {ConnectionScoped} [opts] Narrows the result to one connection's configs.
     * @returns {Promise<{ config_id: string; connection_id?: string; }[]>} The configs created for the specified application.
     */
    getConfigs(slug_1) {
        return __awaiter(this, arguments, void 0, function* (slug, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/slug/${slug}/configs${this.query({ connection_id: opts.connectionId })}`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the specified config.
     * @param {String} slug The application slug.
     * @param {String} [configId] The unique ID of the config.
     * @param {Boolean} [excludeOptions] Whether to exclude the options from the fields in the response.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<Config>} The specified config.
     */
    getConfig(slug_1, configId_1, excludeOptions_1) {
        return __awaiter(this, arguments, void 0, function* (slug, configId, excludeOptions, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/f-sdk/slug/${slug}/config${configId ? `/${configId}` : ""}${this.query({ connection_id: opts.connectionId })}`, {
                headers: Object.assign({ authorization: yield this.bearer() }, (excludeOptions ? { disable_field_options: "true" } : {})),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Update the specified config.
     * @param {UpdateConfigPayload} payload The update payload.
     * @returns {Promise<Config>} The specified config.
     */
    updateConfig(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/f-sdk/config`, {
                method: "PUT",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify(payload),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Delete the specified config.
     * @param {String} slug The application slug.
     * @param {String} [configId] The unique ID of the config.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<unknown>}
     */
    deleteConfig(slug_1, configId_1) {
        return __awaiter(this, arguments, void 0, function* (slug, configId, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/f-sdk/slug/${slug}/config${configId ? `/${configId}` : ""}${this.query({ connection_id: opts.connectionId })}`, {
                method: "DELETE",
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Enables or disables a single workflow within a config, without re-installing the config.
     * @param {ToggleConfigWorkflowPayload} payload The toggle payload.
     * @returns {Promise<ConfigWorkflow[]>} The updated list of workflows in the config.
     */
    toggleConfigWorkflow(payload) {
        return __awaiter(this, void 0, void 0, function* () {
            const { slug, config_id, workflow_id, enabled, connection_id } = payload;
            const res = yield this.request(`${this.baseUrl}/api/v2/public/slug/${slug}/config/${config_id}/workflows/${workflow_id}${this.query({ connection_id })}`, {
                method: "PATCH",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify({ enabled }),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return data.workflows;
        });
    }
    /**
     * Returns the specified field of the config.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String} [workflowId] The unique ID of the workflow.
     * @param {Record<string, unknown>} [payload] The payload to be sent in the request body.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<Field>} The specified config field.
     */
    getConfigField(slug_1, fieldId_1, workflowId_1, payload_1) {
        return __awaiter(this, arguments, void 0, function* (slug, fieldId, workflowId, payload, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/config/field/${fieldId}${this.query({ workflow_id: workflowId, connection_id: opts.connectionId })}`, {
                method: "POST",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                    slug,
                },
                body: JSON.stringify(payload || {}),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Update the specified config field value.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String | Number | Boolean | null} value The new value for the field.
     * @param {String} [workflowId] The unique ID of the workflow.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<Field>} The updated config field.
     */
    updateConfigField(slug_1, fieldId_1, value_1, workflowId_1) {
        return __awaiter(this, arguments, void 0, function* (slug, fieldId, value, workflowId, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/config/field/${fieldId}${this.query({ workflow_id: workflowId, connection_id: opts.connectionId })}`, {
                method: "PUT",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                    slug,
                },
                body: JSON.stringify({ value }),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Delete the specified config field value.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String} [workflowId] The unique ID of the workflow.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<unknown>}
     */
    deleteConfigField(slug_1, fieldId_1, workflowId_1) {
        return __awaiter(this, arguments, void 0, function* (slug, fieldId, workflowId, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/config/field/${fieldId}${this.query({ workflow_id: workflowId, connection_id: opts.connectionId })}`, {
                method: "DELETE",
                headers: {
                    authorization: yield this.bearer(),
                    slug,
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the options for the specified field.
     * @param {String} lhs The selected value of the lhs field.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String} [workflowId] The unique ID of the workflow, if this is a workflow field.
     * @param {ConnectionScoped} [opts] Names the connection whose config to resolve against.
     * @returns {Promise<RuleOptions>} The specified rule field's options.
     */
    getFieldOptions(lhs_1, slug_1, fieldId_1, workflowId_1) {
        return __awaiter(this, arguments, void 0, function* (lhs, slug, fieldId, workflowId, opts = {}) {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/config/rule-engine/${fieldId}${this.query({ workflow_id: workflowId, connection_id: opts.connectionId })}`, {
                method: "POST",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                    slug,
                },
                body: JSON.stringify({
                    rule_column: { lhs },
                }),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the private workflows for the specified application.
     * @param {Object} params
     * @param {String} [params.slug]
     * @param {String} [params.name]
     * @param {Number} [params.page]
     * @param {Number} [params.limit]
     * @param {String} [params.start_date] ISO date string — filter workflows created on or after this date.
     * @param {String} [params.end_date] ISO date string — filter workflows created on or before this date.
     * @param {Boolean} [params.published] Filter by workflow published status.
     * @returns
     */
    getWorkflows() {
        return __awaiter(this, arguments, void 0, function* (_a = {}) {
            var { page = 1, limit = 100 } = _a, rest = __rest(_a, ["page", "limit"]);
            const query = new URLSearchParams({ page: String(page), limit: String(limit) });
            for (const key of Object.keys(rest)) {
                const value = rest[key];
                if (value !== undefined && value !== "")
                    query.set(key, String(value));
            }
            const res = yield this.request(`${this.baseUrl}/api/v2/public/workflow?${query}`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Create a public workflow for the linked account.
     * @param {Object} params
     * @param {String} params.name The workflow name.
     * @param {String} [params.description] The workflow description.
     * @param {String} [params.slug] The application slug in which this workflow should be created.
     * If slug isn't set, the workflow will be created in the organization's default application.
     * @returns {Promise<PublicWorkflow>} The created public workflow.
     */
    createWorkflow(params) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const res = yield this.request(`${this.baseUrl}/api/v2/public/workflow`, {
                method: "POST",
                headers: {
                    authorization: yield this.bearer(),
                    "content-type": "application/json",
                },
                body: JSON.stringify({
                    name: params.name,
                    description: params.description,
                    slug: params.slug,
                }),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            const data = yield res.json();
            return (_a = data === null || data === void 0 ? void 0 : data.workflow) !== null && _a !== void 0 ? _a : data;
        });
    }
    /**
     * Delete the specified public workflow.
     * @param {String} workflowId The workflow ID.
     * @returns {Promise<unknown>}
     */
    deleteWorkflow(workflowId) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/workflow/${workflowId}`, {
                method: "DELETE",
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the execution payload for the specified public workflow.
     * @param {String} workflowId The workflow ID.
     * @returns {Promise<WorkflowPayloadResponse>} The workflow payload response.
     */
    getWorkflowPayload(workflowId) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/workflow/request-structure/${workflowId}`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Execute the specified public workflow.
     * @param {ExecuteWorkflowPayload} options The execution payload.
     * @param {String} options.worklfow The workflow id or alias.
     * @param {String} [options.slug] The application's slug this workflow belongs to. Slug is required if you're using workflow alias.
     * @param {Record<string, any>} [options.payload] The execution payload.
     * @param {String} [options.config_id] The config to execute against.
     * @param {String} [options.connection_id] The connection to authenticate the run through.
     * @returns {Promise<unknown>}
     */
    executeWorkflow(options) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/workflow/${options === null || options === void 0 ? void 0 : options.worklfow}/execute`, {
                method: "POST",
                headers: Object.assign(Object.assign({ authorization: yield this.bearer(), "content-type": "application/json", slug: (options === null || options === void 0 ? void 0 : options.slug) || "", sync_execution: (options === null || options === void 0 ? void 0 : options.sync_execution) ? "true" : "false" }, ((options === null || options === void 0 ? void 0 : options.config_id) ? { config_id: options.config_id } : {})), ((options === null || options === void 0 ? void 0 : options.connection_id) ? { connection_id: options.connection_id } : {})),
                body: JSON.stringify(options === null || options === void 0 ? void 0 : options.payload),
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the workflow execution logs for the linked account.
     * @param {Object} [params]
     * @param {Number} [params.page]
     * @param {Number} [params.limit]
     * @param {String} [params.status] - Filter by execution status (COMPLETED, RUNNING, ERRORED, STOPPED, STOPPING, TIMED_OUT)
     * @param {String} [params.workflow_name] - Filter by workflow name
     * @param {String} [params.workflow_id] - Filter by workflow ID
     * @param {String} [params.start_date] - Filter executions after this date
     * @param {String} [params.end_date] - Filter executions before this date
     * @param {String} [params.execution_type] - Filter by execution type (SYNC, ASYNC)
     * @param {String} [params.execution_source] - Filter by execution source (Event, Schedule, API Call)
     * @returns {Promise<PaginatedResponse<Execution>>} The paginated workflow execution logs.
     */
    getExecutions() {
        return __awaiter(this, arguments, void 0, function* (_a = {}) {
            var { page = 1, limit = 10 } = _a, rest = __rest(_a, ["page", "limit"]);
            const query = new URLSearchParams({ page: String(page), limit: String(limit) });
            for (const key of Object.keys(rest)) {
                const value = rest[key];
                if (value !== undefined && value !== "")
                    query.set(key, String(value));
            }
            const res = yield this.request(`${this.baseUrl}/api/v2/public/execution?${query}`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
    /**
     * Returns the specified workflow execution log.
     * @param {String} executionId The execution ID.
     * @returns {Promise<Execution>} The specified execution log.
     */
    getExecution(executionId) {
        return __awaiter(this, void 0, void 0, function* () {
            const res = yield this.request(`${this.baseUrl}/api/v2/public/execution/${executionId}`, {
                headers: {
                    authorization: yield this.bearer(),
                },
            });
            if (res.status >= 400 && res.status < 600) {
                const error = yield res.json();
                throw error;
            }
            return yield res.json();
        });
    }
}
exports.Refold = Refold;
