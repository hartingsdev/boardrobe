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
	/** Allowed audiences (`aud`) of access tokens; default: client id and `<ORIGIN>/mcp`. */
	mcpAudiences: string[];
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

	const webUrl = (name: string): URL | undefined => {
		const value = required(name);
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

	const origin = webUrl('ORIGIN');
	const dataDir = required('DATA_DIR');
	const oidcIssuer = webUrl('OIDC_ISSUER');
	const oidcClientId = required('OIDC_CLIENT_ID');
	const oidcClientSecret = required('OIDC_CLIENT_SECRET');
	const sessionSecret = required('SESSION_SECRET');
	const backupDir = required('BACKUP_DIR');

	if (oidcIssuer?.protocol === 'http:' && !allowsInsecureRequests(oidcIssuer)) {
		problems.push('OIDC_ISSUER must use https (http only for localhost and 127.0.0.1)');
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

	return {
		origin: origin!,
		dataDir: dataDir!,
		oidcIssuer: oidcIssuer!,
		oidcIssuerText: text('OIDC_ISSUER')!,
		oidcClientId: oidcClientId!,
		oidcClientSecret: oidcClientSecret!,
		// A provider that knows resource indicators (RFC 8707) sets the address of the protected resource as
		// the audience; otherwise it is usually the client id.
		mcpAudiences:
			audiences.length > 0 ? audiences : [oidcClientId!, new URL('/mcp', origin!).href],
		sessionSecret: sessionSecret!,
		backupDir: backupDir!
	};
}
