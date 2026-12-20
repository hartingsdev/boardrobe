/** A separate client of the same provider, through which only AI programs sign in. */
export interface McpClient {
	issuer: URL;
	/** `MCP_OIDC_ISSUER` exactly as written, see `Config.oidcIssuerText`. */
	issuerText: string;
	clientId: string;
	/** Allowed audiences (`aud`) of access tokens from this issuer: client id and `<ORIGIN>/mcp`. */
	audiences: string[];
}

export interface Config {
	origin: URL;
	dataDir: string;
	oidcIssuer: URL;
	/**
	 * `OIDC_ISSUER` exactly as written (without surrounding whitespace). For addresses without a path
	 * `oidcIssuer.href` appends a slash that the provider may not write; the issuer, however, is compared
	 * literally.
	 */
	oidcIssuerText: string;
	oidcClientId: string;
	oidcClientSecret: string;
	/**
	 * Allowed audiences (`aud`) of access tokens from `oidcIssuer`; default: client id and `<ORIGIN>/mcp`.
	 */
	mcpAudiences: string[];
	/** `null`: AI programs use the same client as the web sign-in. */
	mcpClient: McpClient | null;
	/** Are access tokens from `oidcIssuer` valid? Always without `mcpClient`, otherwise only on request. */
	acceptsWebClientTokens: boolean;
	sessionSecret: string;
	backupDir: string;
}

const MIN_SESSION_SECRET_LENGTH = 32;

/** http is allowed only for a provider on the same machine (development and tests). */
export function allowsInsecureRequests(issuer: URL): boolean {
	return (
		issuer.protocol === 'http:' && (issuer.hostname === 'localhost' || issuer.hostname === '127.0.0.1')
	);
}

/**
 * Reads the configuration from environment variables. If something is wrong, it throws an Error that
 * names all faulty variables but no values.
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
	const problems: string[] = [];

	const text = (name: string): string | undefined => env[name]?.trim() || undefined;

	const required = (name: string): string | undefined => {
		const value = text(name);
		if (value === undefined) problems.push(`${name} is missing`);
		return value;
	};

	const optionalWebUrl = (name: string): URL | undefined => {
		const value = text(name);
		if (value === undefined) return undefined;
		try {
			const url = new URL(value);
			if (url.protocol === 'http:' || url.protocol === 'https:') return url;
		} catch {
			// falls through to the message below
		}
		problems.push(`${name} must be an http or https address`);
		return undefined;
	};

	const webUrl = (name: string): URL | undefined =>
		required(name) === undefined ? undefined : optionalWebUrl(name);

	const requireHttps = (name: string, issuer: URL | undefined) => {
		if (issuer?.protocol === 'http:' && !allowsInsecureRequests(issuer)) {
			problems.push(`${name} must use https (http only for localhost and 127.0.0.1)`);
		}
	};

	const origin = webUrl('ORIGIN');
	const dataDir = required('DATA_DIR');
	const oidcIssuer = webUrl('OIDC_ISSUER');
	const oidcClientId = required('OIDC_CLIENT_ID');
	const oidcClientSecret = required('OIDC_CLIENT_SECRET');
	const sessionSecret = required('SESSION_SECRET');
	const backupDir = required('BACKUP_DIR');

	requireHttps('OIDC_ISSUER', oidcIssuer);

	const mcpIssuer = optionalWebUrl('MCP_OIDC_ISSUER');
	const mcpClientId = text('MCP_OIDC_CLIENT_ID');
	const acceptWebClient = text('MCP_ACCEPT_WEB_CLIENT');
	requireHttps('MCP_OIDC_ISSUER', mcpIssuer);
	if ((text('MCP_OIDC_ISSUER') === undefined) !== (mcpClientId === undefined)) {
		problems.push('MCP_OIDC_ISSUER and MCP_OIDC_CLIENT_ID belong together: set both or neither');
	}
	if (mcpIssuer && mcpIssuer.href === oidcIssuer?.href) {
		problems.push('MCP_OIDC_ISSUER must differ from OIDC_ISSUER');
	}
	if (acceptWebClient !== undefined && acceptWebClient !== 'true' && acceptWebClient !== 'false') {
		problems.push('MCP_ACCEPT_WEB_CLIENT must be true or false');
	}

	// The placeholder `<…>` from docs/operations.md is long enough, but publicly known.
	if (sessionSecret?.startsWith('<')) {
		problems.push('SESSION_SECRET is still the placeholder from the instructions');
	} else if (sessionSecret !== undefined && sessionSecret.length < MIN_SESSION_SECRET_LENGTH) {
		problems.push(`SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters long`);
	}

	if (problems.length > 0) {
		throw new Error(`Invalid configuration: ${problems.join('; ')}`);
	}

	const audiences = (text('MCP_AUDIENCES') ?? '')
		.split(',')
		.map((audience) => audience.trim())
		.filter((audience) => audience !== '');

	const mcpAddress = new URL('/mcp', origin!).href;

	return {
		origin: origin!,
		dataDir: dataDir!,
		oidcIssuer: oidcIssuer!,
		oidcIssuerText: text('OIDC_ISSUER')!,
		oidcClientId: oidcClientId!,
		oidcClientSecret: oidcClientSecret!,
		// A provider that knows resource indicators (RFC 8707) sets the address of the protected resource as
		// the audience; otherwise it is usually the client id.
		mcpAudiences: audiences.length > 0 ? audiences : [oidcClientId!, mcpAddress],
		mcpClient: mcpIssuer
			? {
					issuer: mcpIssuer,
					issuerText: text('MCP_OIDC_ISSUER')!,
					clientId: mcpClientId!,
					audiences: [mcpClientId!, mcpAddress]
				}
			: null,
		acceptsWebClientTokens: !mcpIssuer || acceptWebClient === 'true',
		sessionSecret: sessionSecret!,
		backupDir: backupDir!
	};
}
