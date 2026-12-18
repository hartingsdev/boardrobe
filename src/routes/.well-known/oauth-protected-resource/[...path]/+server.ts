import { error, json } from '@sveltejs/kit';
import { getOidcConfiguration, ProviderError } from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

// Öffentliche Angaben ohne Bezug zu einer Person; auch Programme im Browser dürfen sie lesen.
const CORS = { 'access-control-allow-origin': '*' };

/**
 * Beschreibt `/mcp` als geschützte Ressource (RFC 9728), damit KI-Programme den Anmeldedienst
 * finden. Die Adresse zur Ressource endet auf `/mcp`; manche Programme fragen nur ohne Pfad.
 */
export const GET: RequestHandler = async ({ params }) => {
	if (params.path !== '' && params.path !== 'mcp') error(404, 'Nicht gefunden');
	const { config } = getRuntime();
	return json(
		{
			resource: new URL('/mcp', config.origin).href,
			authorization_servers: [await issuerOf(config)],
			scopes_supported: ['openid', 'offline_access'],
			bearer_methods_supported: ['header']
		},
		{ headers: CORS }
	);
};

// MCP-Programme im Browser schicken `MCP-Protocol-Version` mit und fragen deshalb vorher an.
export const OPTIONS: RequestHandler = () =>
	new Response(null, {
		status: 204,
		headers: {
			...CORS,
			'access-control-allow-methods': 'GET',
			'access-control-allow-headers': 'MCP-Protocol-Version'
		}
	});

/**
 * Der Aussteller, wie der Anbieter ihn schreibt; ersatzweise `OIDC_ISSUER` im Wortlaut (nicht als
 * `URL`, die einen Schrägstrich anhängen kann).
 */
async function issuerOf(config: Config): Promise<string> {
	try {
		return (await getOidcConfiguration(config)).serverMetadata().issuer;
	} catch (problem) {
		if (problem instanceof ProviderError) return config.oidcIssuerText;
		throw problem;
	}
}
