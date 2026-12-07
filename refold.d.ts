/**
 * Refold Frontend SDK
 */
export declare enum AuthType {
    OAuth2 = "oauth2",
    KeyBased = "keybased"
}
/**
 * The auth types a universal connector can offer, as keyed in
 * {@link Application.auth_type_options}. A native application is only ever an
 * {@link AuthType}; a connector names its own and may support several, so the caller has
 * to say which one it is submitting.
 */
export declare enum ConnectorAuthType {
    OAuth2 = "oauth2",
    ApiKey = "api_key",
    BasicAuth = "basic_auth",
    BearerToken = "bearer_token",
    OAuth1 = "oauth1",
    NoAuth = "noauth"
}
export declare enum AuthStatus {
    Active = "active",
    Expired = "expired"
}
/** The OAuth grant an application uses. Absent ⇒ {@link GrantType.AuthorizationCode}. */
export declare enum GrantType {
    AuthorizationCode = "authorization_code",
    AuthorizationCodePKCE = "authorization_code_pkce",
    ClientCredentials = "client_credentials"
}
/** An application in Refold. */
/**
 * What kind of connector an application is. Universal connectors are configured in
 * Refold rather than shipped as native integrations, and authenticate through their
 * own endpoints — {@link Refold.connect} and {@link Refold.disconnect} route on this.
 */
export type ConnectorKind = "native" | "custom" | "universal_connector";
export interface Application {
    /** Application ID */
    app_id: string;
    /** Whether this is a native app, a custom app, or a universal connector. */
    kind?: ConnectorKind;
    /**The application name. */
    name: string;
    /**The application description. */
    description: string;
    /**The application icon. */
    icon: string;
    /**
     * @deprecated Use `slug` instead.
     * The application slug for native apps and `custom` for custom apps.
     */
    type: string | "custom";
    /** The application slug. */
    slug: string;
    /** The categories/tags for the application. */
    tags?: string[];
    /**
     * OAuth grant type. Absent ⇒ {@link GrantType.AuthorizationCode}. Pass this
     * to {@link Refold.connect} as {@link OAuthParams.grantType}; for
     * {@link GrantType.ClientCredentials} (machine-to-machine) `connect()` routes
     * to the OAuth path regardless of `type`, submits the fields to the server,
     * and opens no browser window.
     */
    grant_type?: GrantType;
    /** The supported auth types for the application, and the fields required from the user to connect the application. */
    auth_type_options?: {
        [authType in AuthType | ConnectorAuthType]?: InputField[];
    };
    /**
     * Whether the application supports several connections per linked account. Absent,
     * rather than `false`, for the applications that do not.
     */
    has_multi_auth_enabled?: boolean;
    /** The list of connected accounts for this application */
    connected_accounts?: {
        /** Names this connection to the methods that act on one. */
        connection_id?: string;
        /** The credential set this connection was opened against. */
        auth_profile_id?: string;
        /** The display name of the `auth_profile_id` above. */
        auth_profile_name?: string;
        /** The identifier (username, email, etc.) of the connected account. */
        identifier: unknown;
        /** The auth type used to connect the account. */
        auth_type?: AuthType | ConnectorAuthType;
        /** The timestamp at which the account was connected. */
        connectedAt: string;
        /** The current status of the connection. */
        status?: AuthStatus;
        /** Caller-supplied metadata stored against this connection. */
        user_defined_fields?: Record<string, unknown>;
    }[];
    /**
     * The type of auth used by application.
     * @deprecated Check `auth_type_options` and `connected_accounts` for multiple auth types support.
     */
    auth_type: "oauth2" | "keybased";
    /**
     * Whether the user has connected the application.
     * @deprecated Check `connected_accounts` for multiple auth types support.
     */
    connected?: boolean;
    /**
     * Whether the connection has expired and re-auth is required.
     * @deprecated Check `connected_accounts` for multiple auth types support.
     */
    reauth_required?: boolean;
    /**
     * The fields required from the user to connect the application (for `keybased` auth type).
     * @deprecated Check `auth_type_options` for multiple auth types support.
     */
    auth_input_map?: InputField[];
}
/** An Input field to take input from the user. */
export interface InputField {
    /** Key name of the field. */
    name: string;
    /** Input type of the field. */
    type: string;
    /** Whether the field is required. */
    required: boolean;
    /** Whether the field accepts multiple values. */
    multiple?: boolean;
    /** The placeholder of the field. */
    placeholder: string;
    /** The label of the field. */
    label: string;
    /** The help text for the field. */
    help_text?: string;
    /** The options for the field. */
    options?: {
        name?: string;
        value: string;
    }[];
}
/** Which credentials a connect uses, and what to store against the connection. */
export interface ConnectionTarget {
    /**
     * The credential set to connect with, from an application's auth profiles. Omitted,
     * the application's default profile is used.
     */
    authProfileId?: string;
    /** An existing connection to re-authenticate instead of opening a new one. */
    connectionId?: string;
    /** Caller metadata to store against the connection. */
    userDefinedFields?: Record<string, unknown>;
    /**
     * Values the application requires before it can be connected. Read by applications
     * on auth profiles and by connectors; other native applications take theirs as flat
     * keys in `payload`.
     */
    preRequisiteFields?: Record<string, unknown>;
}
export interface OAuthParams extends ConnectionTarget {
    /** The application slug. */
    slug: string;
    /** The key value pairs of auth data. */
    payload?: Record<string, string>;
    /**
     * The application's OAuth grant (from the app object). It no longer selects the
     * transport — every connect is a POST and the server decides — but it still
     * routes: {@link Refold.connect} sends a payload-bearing connect down the OAuth
     * path rather than the key-based one when this names
     * {@link GrantType.ClientCredentials} and no `type` was given. Pass `type`
     * explicitly and it is not needed.
     */
    grantType?: GrantType;
    /** Whether to close the authentication window automatically once the connection succeeds or the wait times out. */
    autoClose?: boolean;
    /** Maximum time in milliseconds to wait for authentication before giving up. Set to `0` to wait indefinitely. Defaults to 3 minutes. */
    timeout?: number;
    /**
     * Signal used to give up on an in-progress authentication — abort it and the
     * returned promise resolves `false`. Providers that sever the authentication
     * window's handle make an abandoned flow undetectable, so this is the only way
     * to end such a wait before the `timeout`.
     */
    signal?: AbortSignal;
}
export interface KeyBasedParams extends ConnectionTarget {
    /** The application slug. */
    slug: string;
    /** The key value pairs of auth data. */
    payload?: Record<string, string>;
    /**
     * The auth type being submitted, as named by the application's
     * {@link Application.auth_type_options}. Universal connectors distinguish
     * `api_key` / `basic_auth` / `bearer_token`, so a connector offering more than one
     * cannot be resolved from the credentials alone.
     */
    authType?: AuthType | ConnectorAuthType;
}
export interface ConnectParams extends OAuthParams {
    /**
     * The authentication type to use — an {@link AuthType} for native applications, or
     * one of a universal connector's own types (a key of
     * {@link Application.auth_type_options}). If not provided, it defaults to `keybased`
     * when a payload is given, otherwise `oauth2`.
     */
    type?: AuthType | ConnectorAuthType;
}
/**
 * Names the connection a call acts on. An account holds one config per connection under
 * the same `config_id`, so `config_id` alone does not identify one. Omitted, the call
 * targets the default connection, which an application on auth profiles may not have —
 * writing a config for one without naming its connection is rejected.
 */
export interface ConnectionScoped {
    /** The unique ID of the connection, from {@link Application.connected_accounts}. */
    connectionId?: string;
}
/** The payload object for config. */
export interface ConfigPayload {
    /** The application slug. */
    slug: string;
    /**  Unique ID for the config. */
    config_id?: string;
    /** The connection this config belongs to. See {@link ConnectionScoped}. */
    connection_id?: string;
    /** The dynamic label mappings. */
    labels?: Label[];
}
/** Label Mapping */
export interface Label {
    /** The label name. */
    name: string;
    /** The label value. */
    value: string | number | boolean;
}
/** The configuration data for an application. */
export interface UpdateConfigPayload {
    /** The application slug */
    slug: string;
    /** Unique ID for the config. */
    config_id?: string;
    /** The connection this config belongs to. See {@link ConnectionScoped}. */
    connection_id?: string;
    /** A map of application fields and their values. */
    fields: Record<string, string | number | boolean>;
    /** The config workflows data. */
    workflows: WorkflowPayload[];
}
/** The workflow. */
export interface WorkflowPayload {
    /** The ID of the workflow. */
    id: string;
    /** Whether the workflow is enabled. */
    enabled: boolean;
    /** A map of workflow field names and their values. */
    fields: Record<string, string | number | boolean>;
}
/** The payload object for toggling a config workflow. */
export interface ToggleConfigWorkflowPayload {
    /** The application slug. */
    slug: string;
    /** Unique ID for the config. */
    config_id: string;
    /** Unique ID for the workflow. */
    workflow_id: string;
    /** Whether the workflow should be enabled. */
    enabled: boolean;
    /** The connection this config belongs to. See {@link ConnectionScoped}. */
    connection_id?: string;
}
export interface RefoldOptions {
    /** The base URL of the Refold API. You don't need to set this. */
    baseUrl?: string;
    /** The session token. */
    token?: string;
    /**
     * The single-use code from a connect URL, traded for a session token as soon as the SDK is
     * constructed. Instances on one page given the same code share that exchange.
     * Prefer this over `token`: a code that reaches the wrong person is already spent, whereas a
     * token stays usable until it expires. Ignored if `token` or `getToken` is also given.
     */
    code?: string;
    /**
     * Fetches a token from your backend, for tokens that expire during a session. The SDK calls it
     * when constructed, again shortly before the token's `expires_in` runs out (on a timer, so an
     * idle page keeps a valid token), and again when a request is rejected with 401, which it then
     * retries once. Tokens are held in memory only.
     * With `token` also given, that token is used first and this is called only to replace it.
     */
    getToken?: () => Promise<AccessToken>;
}
/** What a {@link RefoldOptions.getToken} callback resolves to: the shape of an OAuth token response. */
export interface AccessToken {
    /** The token, sent as `Authorization: Bearer <access_token>`. */
    access_token: string;
    /** How many seconds the token stays valid. Without it, the token is replaced only after a 401. */
    expires_in?: number;
}
export interface RuleOptions {
    rule_column: {
        rhs: {
            name: string;
            type: "text" | "select";
            options?: Label[];
        };
        operator: {
            name: string;
            type: "select";
            options: Label[];
        };
    };
    conditional_code_stdout?: string[];
    error?: {
        message?: string;
        stack?: string;
    };
}
/** A public workflow in Refold. */
export interface PublicWorkflow {
    /**The workflow ID. */
    _id: string;
    /**The workflow name. */
    name: string;
    /**The workflow description. */
    description?: string;
    /**The application's slug in which this workflow exists. */
    slug?: string;
    /**The workflow created at. */
    createdAt: string;
    /**The workflow updated at. */
    updatedAt: string;
    /**Whether the workflow is published. */
    published: boolean;
}
/** The payload for creating a public workflow for the linked account. */
export interface PublicWorkflowPayload {
    /**The workflow name. */
    name: string;
    /**The workflow description. */
    description?: string;
    /** The application slug in which this workflow should be created. */
    slug?: string;
}
/** Parameters for filtering and paginating the list of workflows. */
export interface PublicWorkflowsPayload extends PaginationProps {
    /** Filter workflows by the application slug. */
    slug?: string;
    /** Filter workflows by name (partial match). */
    name?: string;
    /** Filter workflows created on or after this ISO 8601 date string. */
    start_date?: string;
    /** Filter workflows created on or before this ISO 8601 date string. */
    end_date?: string;
    /** Filter by workflow published status. `true` returns only published workflows, `false` returns only drafts. */
    published?: boolean;
    /** Any additional filter keys supported by the API. */
    [key: string]: string | number | boolean | undefined;
}
interface PaginationProps {
    page?: number;
    limit?: number;
}
/** The current status of a workflow execution. */
export type ExecutionStatus = "COMPLETED" | "RUNNING" | "ERRORED" | "STOPPED" | "STOPPING" | "TIMED_OUT";
/** The trigger source that initiated a workflow execution. */
export type ExecutionSource = "Event" | "Schedule" | "API Call";
/** Whether a workflow execution runs synchronously (waits for result) or asynchronously (fire-and-forget). */
export type ExecutionType = "SYNC" | "ASYNC";
/** Filters for narrowing down the list of workflow executions. */
export interface ExecutionFilters {
    /** Filter executions by their current status. */
    status?: ExecutionStatus;
    /** Filter executions by workflow name (partial match). */
    workflow_name?: string;
    /** Filter executions by workflow ID. */
    workflow_id?: string;
    /** Filter executions that started on or after this ISO 8601 date string. */
    start_date?: string;
    /** Filter executions that started on or before this ISO 8601 date string. */
    end_date?: string;
    /** Filter by how the execution was invoked — synchronously or asynchronously. */
    execution_type?: ExecutionType;
    /** Filter by the trigger source that initiated the execution. */
    execution_source?: ExecutionSource;
}
/** Parameters for filtering and paginating the list of workflow executions. */
export interface GetExecutionsParams extends PaginationProps, ExecutionFilters {
    /** Any additional filter keys supported by the API. */
    [key: string]: string | number | undefined;
}
interface PaginatedResponse<T> {
    docs: T[];
    totalDocs: number;
    limit: number;
    totalPages: number;
    page: number;
}
export interface Config {
    slug: string;
    config_id?: string;
    /**
     * The connection this config belongs to. An account on auth profiles holds one
     * config per connection under the same `config_id`.
     */
    connection_id?: string;
    fields?: ConfigField[];
    workflows?: ConfigWorkflow[];
    field_errors?: {
        id: string;
        name: string;
        error: {
            message: string;
            error?: unknown;
        };
    }[];
}
export interface ConfigField {
    id: string;
    name: string;
    field_type: "text" | "date" | "number" | "url" | "email" | "textarea" | "select" | "json" | "map" | "map_v2" | "rule_engine" | string;
    options?: {
        name?: string;
        value: string;
    }[];
    parent?: string;
    labels?: {
        name?: string;
        value: string;
    }[];
    multiple?: boolean;
    required?: boolean;
    hidden?: boolean;
    value?: any;
    /** The placeholder for the field. */
    placeholder?: string;
    /** The help text for the field. */
    help_text?: string;
    /** The page this field is associated with. */
    associated_page?: string;
}
export interface ConfigWorkflow {
    id: string;
    name: string;
    description?: string;
    enabled: boolean;
    fields?: ConfigField[];
}
export interface WorkflowPayloadResponse {
    payload: Record<string, any>;
    schema?: unknown;
    schema_interpreted?: unknown;
}
export interface ExecuteWorkflowPayload {
    /**The workflow id or alias. */
    worklfow: string;
    /** The application's slug this workflow belongs to. */
    slug?: string;
    /** The payload to execute the workflow. */
    payload?: Record<string, any>;
    /** Whether to execute the workflow synchronously. */
    sync_execution?: boolean;
    /** The config to execute against. */
    config_id?: string;
    /**
     * The connection to authenticate the run through. One `config_id` can span several
     * connections, so send both to name the config and the credentials.
     */
    connection_id?: string;
}
export interface Execution {
    _id: string;
    id?: string;
    name: string;
    org_id: string;
    associated_application: {
        _id: string;
        name: string;
        icon?: string;
    };
    status: ExecutionStatus;
    associated_workflow: {
        _id: string;
        name: string;
    };
    associated_trigger_application: {
        _id: string;
        name: string;
        icon?: string;
        app_type?: "custom" | string;
        origin_trigger: {
            _id: string;
            name: string;
        };
    };
    trigger_application_event?: string;
    linked_account_id: string;
    environment: "test" | "production";
    config_id: string;
    associated_event_id: string;
    custom_trigger_id?: string;
    custom_application_id?: string;
    completion_percentage?: number;
    nodes?: {
        node_id: string;
        node_name: string;
        node_type: string;
        node_status: "Success" | "Ready" | "Errored" | "Waiting" | "Stopped" | "Rejected" | "Errored_and_Skipped" | "Timed_Out";
        is_batch?: boolean;
        attempts_made: number;
        maximum_attempts: number;
        input_data: unknown;
        latest_output: unknown;
    }[];
    createdAt: string;
}
declare class Refold {
    private baseUrl;
    token: string;
    private code;
    private getToken?;
    /** When the token expires, in epoch milliseconds. `Infinity` when its lifetime is unknown. */
    private tokenExpiresAt;
    /** The `getToken` call in flight, shared by everything waiting on a new token. */
    private tokenRequest?;
    /** Fetches the next token before this one expires. */
    private tokenRefreshTimer?;
    /**
     * Refold Frontend SDK
     * @param {Object} options The options to configure the Refold SDK.
     * @param {String} [options.code] The single-use code from a connect URL.
     * @param {String} [options.token] The session token.
     * @param {Function} [options.getToken] Fetches a token from your backend, initially and whenever the current one expires.
     * @param {String} [options.baseUrl=https://app.refold.ai] The base URL of the Refold API.
     */
    constructor(options?: RefoldOptions);
    /**
     * The `Authorization` header every request carries. A code's session token comes from the
     * exchange the constructor started, and is held in memory only, so it never reaches the URL,
     * storage or anywhere else the page can leak it.
     * @private
     */
    private bearer;
    /**
     * Replaces the token with one from `getToken`. Callers that overlap share one call, so a burst
     * of requests, or of 401s, asks your backend once. A failure is not kept, so the next request
     * asks again.
     * @private
     */
    private refreshToken;
    /** @private */
    private fetchToken;
    /**
     * Fetches the next token before this one expires, whether or not the page makes a request, so
     * a page left idle past expiry doesn't put a `getToken` round-trip in `connect()`'s click path.
     * The timer holds the instance weakly: an app that drops it stops the refreshes instead of
     * keeping it alive. A failed refresh is left to the next request.
     * @private
     */
    private scheduleTokenRefresh;
    /**
     * `fetch` for every authenticated request. With `getToken`, a request rejected with 401 is sent
     * once more with a new token, since the one it carried may have expired or been revoked.
     * @private
     */
    private request;
    /**
     * The page's one exchange of this code, shared by every call and every instance given it, so
     * none of them races another to spend it. A failure is not cached — a spent code fails again
     * anyway, while caching the rejection would let one network blip brick the page for good.
     * @private
     */
    private startExchange;
    /**
     * Claims a connect code, which spends it. Unauthenticated by construction — possession of the
     * code is the credential, and the page holding it has nothing else to present.
     * @private
     */
    private exchangeCode;
    /**
     * Returns the org & customer details for the associated token.
     * @private
     * @returns {Promise<unknown>}
     */
    getAccountDetails(): Promise<unknown>;
    /**
     * Returns the org & customer details for the associated token.
     * @private
     * @returns {Promise<unknown>}
     */
    updateAccount(payload: Record<string, unknown>): Promise<unknown>;
    /**
     * Returns the list of enabled applications and their details.
     * @returns {Promise<Application[]>} The list of applications.
     */
    getApp(): Promise<Application[]>;
    /**
     * Returns the application details for the specified application, provided
     * the application is enabled in Refold.
     * @param {String} slug The application slug.
     * @returns {Promise<Application>} The application details.
     */
    getApp(slug: string): Promise<Application>;
    /**
     * Returns all the enabled apps.
     * @returns {Promise<Application[]>} The list of applications.
     */
    getApps(): Promise<Application[]>;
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
    private integrate;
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
    private oauth;
    /**
     * Save auth data for the specified keybased application.
     * @param params - The parameters for key-based auth.
     * @param params.slug - The application slug.
     * @param params.payload - The key value pairs of auth data.
     * @returns {Promise<Boolean>} Whether the auth data was saved successfully.
     */
    private keybased;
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
    connect({ slug, type, payload, grantType, autoClose, timeout, signal, authProfileId, connectionId, userDefinedFields, preRequisiteFields, }: ConnectParams): Promise<boolean>;
    /**
     * Disconnect the specified application and remove any associated data from Refold.
     * @param {String} slug The application slug.
     * @param {AuthType} [type] The authentication type to use. If not provided, it'll remove all the connected accounts.
     * @param {ConnectionScoped} [opts] Names the connection to revoke. Required where the
     *   application holds more than one; the server answers 400 rather than choosing.
     * @returns {Promise<unknown>}
     */
    disconnect(slug: string, type?: AuthType, opts?: ConnectionScoped): Promise<unknown>;
    /**
     * Returns the specified config, or creates one if it doesn't exist.
     * @param {ConfigPayload} payload The payload object for config.
     * @returns {Promise<Config>} The specified config.
     */
    config(payload: ConfigPayload): Promise<Config>;
    /**
     * Builds an encoded query string from the params that have a value, `?` included.
     * Empty when none do.
     * @private
     */
    private query;
    /**
     * Returns the configs created for the specified application.
     * @param {String} slug The application slug.
     * @param {ConnectionScoped} [opts] Narrows the result to one connection's configs.
     * @returns {Promise<{ config_id: string; connection_id?: string; }[]>} The configs created for the specified application.
     */
    getConfigs(slug: string, opts?: ConnectionScoped): Promise<{
        config_id: string;
        connection_id?: string;
    }[]>;
    /**
     * Returns the specified config.
     * @param {String} slug The application slug.
     * @param {String} [configId] The unique ID of the config.
     * @param {Boolean} [excludeOptions] Whether to exclude the options from the fields in the response.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<Config>} The specified config.
     */
    getConfig(slug: string, configId: string, excludeOptions?: boolean, opts?: ConnectionScoped): Promise<Config>;
    /**
     * Update the specified config.
     * @param {UpdateConfigPayload} payload The update payload.
     * @returns {Promise<Config>} The specified config.
     */
    updateConfig(payload: UpdateConfigPayload): Promise<Config>;
    /**
     * Delete the specified config.
     * @param {String} slug The application slug.
     * @param {String} [configId] The unique ID of the config.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<unknown>}
     */
    deleteConfig(slug: string, configId?: string, opts?: ConnectionScoped): Promise<unknown>;
    /**
     * Enables or disables a single workflow within a config, without re-installing the config.
     * @param {ToggleConfigWorkflowPayload} payload The toggle payload.
     * @returns {Promise<ConfigWorkflow[]>} The updated list of workflows in the config.
     */
    toggleConfigWorkflow(payload: ToggleConfigWorkflowPayload): Promise<ConfigWorkflow[]>;
    /**
     * Returns the specified field of the config.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String} [workflowId] The unique ID of the workflow.
     * @param {Record<string, unknown>} [payload] The payload to be sent in the request body.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<Field>} The specified config field.
     */
    getConfigField(slug: string, fieldId: string, workflowId?: string, payload?: Record<string, unknown>, opts?: ConnectionScoped): Promise<Config>;
    /**
     * Update the specified config field value.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String | Number | Boolean | null} value The new value for the field.
     * @param {String} [workflowId] The unique ID of the workflow.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<Field>} The updated config field.
     */
    updateConfigField(slug: string, fieldId: string, value: string | number | boolean | null, workflowId?: string, opts?: ConnectionScoped): Promise<Config>;
    /**
     * Delete the specified config field value.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String} [workflowId] The unique ID of the workflow.
     * @param {ConnectionScoped} [opts] Names the connection whose config this acts on.
     * @returns {Promise<unknown>}
     */
    deleteConfigField(slug: string, fieldId: string, workflowId?: string, opts?: ConnectionScoped): Promise<unknown>;
    /**
     * Returns the options for the specified field.
     * @param {String} lhs The selected value of the lhs field.
     * @param {String} slug The application slug.
     * @param {String} fieldId The unique ID of the field.
     * @param {String} [workflowId] The unique ID of the workflow, if this is a workflow field.
     * @param {ConnectionScoped} [opts] Names the connection whose config to resolve against.
     * @returns {Promise<RuleOptions>} The specified rule field's options.
     */
    getFieldOptions(lhs: string, slug: string, fieldId: string, workflowId?: string, opts?: ConnectionScoped): Promise<RuleOptions>;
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
    getWorkflows({ page, limit, ...rest }?: PublicWorkflowsPayload): Promise<PaginatedResponse<PublicWorkflow>>;
    /**
     * Create a public workflow for the linked account.
     * @param {Object} params
     * @param {String} params.name The workflow name.
     * @param {String} [params.description] The workflow description.
     * @param {String} [params.slug] The application slug in which this workflow should be created.
     * If slug isn't set, the workflow will be created in the organization's default application.
     * @returns {Promise<PublicWorkflow>} The created public workflow.
     */
    createWorkflow(params: PublicWorkflowPayload): Promise<PublicWorkflow>;
    /**
     * Delete the specified public workflow.
     * @param {String} workflowId The workflow ID.
     * @returns {Promise<unknown>}
     */
    deleteWorkflow(workflowId: string): Promise<unknown>;
    /**
     * Returns the execution payload for the specified public workflow.
     * @param {String} workflowId The workflow ID.
     * @returns {Promise<WorkflowPayloadResponse>} The workflow payload response.
     */
    getWorkflowPayload(workflowId: string): Promise<WorkflowPayloadResponse>;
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
    executeWorkflow(options: ExecuteWorkflowPayload): Promise<unknown>;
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
    getExecutions({ page, limit, ...rest }?: GetExecutionsParams): Promise<PaginatedResponse<Execution>>;
    /**
     * Returns the specified workflow execution log.
     * @param {String} executionId The execution ID.
     * @returns {Promise<Execution>} The specified execution log.
     */
    getExecution(executionId: string): Promise<Execution>;
}
export { Refold };
