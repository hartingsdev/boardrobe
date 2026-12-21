import { error, json } from '@sveltejs/kit';
import {
	getMcpOidcConfiguration,
	getOidcConfiguration,
	ProviderError
} from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

// Public details unrelated to any person; programs in the browser may read them too.
const CORS = { 'access-control-allow-origin': '*' };

/**
 * Describes `/mcp` as a protected resource (RFC 9728) so that AI programs can find the sign-in service.
 * The address for the resource ends in `/mcp`; some programs ask only without a path.
 */
export const GET: RequestHandler = async ({ params }) => {
	if (params.path !== '' && params.path !== 'mcp') error(404, 'Not found');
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

// MCP programs in the browser send `MCP-Protocol-Version` and therefore ask beforehand.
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
 * The issuer for AI programs as the provider writes it; failing that, the variable verbatim (not as a
 * `URL`, which can append a slash).
 */
async function issuerOf(config: Config): Promise<string> {
	const { mcpClient } = config;
	try {
		const oidc = await (mcpClient ? getMcpOidcConfiguration(mcpClient) : getOidcConfiguration(config, 'anybody'));
		return oidc.serverMetadata().issuer;
	} catch (problem) {
		if (problem instanceof ProviderError) return mcpClient?.issuerText ?? config.oidcIssuerText;
		throw problem;
	}
}
