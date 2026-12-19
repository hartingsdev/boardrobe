export interface Config {
	origin: URL;
	dataDir: string;
	oidcIssuer: URL;
	/**
	 * `OIDC_ISSUER` genau so, wie er dort steht (ohne Leerraum am Rand). `oidcIssuer.href` hängt
	 * bei Adressen ohne Pfad einen Schrägstrich an, den der Anbieter vielleicht nicht schreibt; der
	 * Aussteller wird aber buchstäblich verglichen.
	 */
	oidcIssuerText: string;
	oidcClientId: string;
	oidcClientSecret: string;
	/** Erlaubte Empfänger (`aud`) von Zugriffstokens; Standard: Client-ID und `<ORIGIN>/mcp`. */
	mcpAudiences: string[];
	sessionSecret: string;
	backupDir: string;
}

const MIN_SESSION_SECRET_LENGTH = 32;

/** http ist nur für einen Anbieter auf dem eigenen Rechner erlaubt (Entwicklung und Tests). */
export function allowsInsecureRequests(issuer: URL): boolean {
	return (
		issuer.protocol === 'http:' && (issuer.hostname === 'localhost' || issuer.hostname === '127.0.0.1')
	);
}

/**
 * Liest die Konfiguration aus Umgebungsvariablen. Bei Fehlern wirft sie einen Error, der alle
 * fehlerhaften Variablen nennt, aber keine Werte.
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
	const problems: string[] = [];

	const text = (name: string): string | undefined => env[name]?.trim() || undefined;

	const required = (name: string): string | undefined => {
		const value = text(name);
		if (value === undefined) problems.push(`${name} fehlt`);
		return value;
	};

	const webUrl = (name: string): URL | undefined => {
		const value = required(name);
		if (value === undefined) return undefined;
		try {
			const url = new URL(value);
			if (url.protocol === 'http:' || url.protocol === 'https:') return url;
		} catch {
			// fällt auf die Meldung unten durch
		}
		problems.push(`${name} muss eine http- oder https-Adresse sein`);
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
		problems.push('OIDC_ISSUER muss https verwenden (http nur für localhost und 127.0.0.1)');
	}

	// Der Platzhalter `<…>` aus docs/betrieb.md ist lang genug, aber öffentlich bekannt.
	if (sessionSecret?.startsWith('<')) {
		problems.push('SESSION_SECRET ist noch der Platzhalter aus der Anleitung');
	} else if (sessionSecret !== undefined && sessionSecret.length < MIN_SESSION_SECRET_LENGTH) {
		problems.push(`SESSION_SECRET muss mindestens ${MIN_SESSION_SECRET_LENGTH} Zeichen lang sein`);
	}

	if (problems.length > 0) {
		throw new Error(`Konfiguration fehlerhaft: ${problems.join('; ')}`);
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
		// Ein Anbieter, der Resource Indicators (RFC 8707) kennt, setzt die Adresse der geschützten
		// Ressource als Empfänger; sonst ist es meist die Client-ID.
		mcpAudiences:
			audiences.length > 0 ? audiences : [oidcClientId!, new URL('/mcp', origin!).href],
		sessionSecret: sessionSecret!,
		backupDir: backupDir!
	};
}
