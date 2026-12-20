import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { json } from '@sveltejs/kit';
import { authenticateBearer, type Caller } from '#lib/server/auth/bearer.js';
import { KeyExpiredError } from '#lib/server/auth/keys.js';
import { ProviderError } from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import { buildMcpServer } from '#lib/server/mcp.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

const CLAUDE_ORIGIN = 'https://claude.ai';

/**
 * MCP over Streamable HTTP, without sessions: every request gets a server of its own. Access only with a
 * key or access token, never through the session cookie of the web interface.
 */
const handler: RequestHandler = async ({ request }) => {
	const { config, db } = getRuntime();

	// Browsers name the calling site. Other sites are not supposed to use the service.
	const origin = request.headers.get('origin');
	if (origin !== null && origin !== config.origin.origin && origin !== CLAUDE_ORIGIN) {
		return json({ message: 'Requests from this site aren’t allowed.' }, { status: 403 });
	}

	const authorization = request.headers.get('authorization');
	let caller: Caller | null;
	try {
		caller = await authenticateBearer(db, config, authorization);
	} catch (problem) {
		if (problem instanceof KeyExpiredError) return unauthorized(config, true, problem.message);
		if (!(problem instanceof ProviderError)) throw problem;
		console.error('MCP access cannot be checked:', problem.message);
		return json(
			{ message: 'The sign-in service is unavailable right now. Please try again later.' },
			{ status: 503 }
		);
	}
	if (!caller) return unauthorized(config, authorization !== null);

	// Without sessions there is neither an event stream (GET) nor anything to end (DELETE).
	if (request.method !== 'POST') {
		return json({ message: 'Only POST is allowed.' }, { status: 405, headers: { allow: 'POST' } });
	}

	// The protocol has not had batch requests (JSON arrays) since 2025-06-18. Besides, a request that is
	// cancelled in the same call through `notifications/cancelled` would stay without an answer.
	// The transport itself answers invalid JSON.
	const body: unknown = await request.clone().json().catch(() => undefined);
	if (Array.isArray(body)) {
		return json(
			{
				jsonrpc: '2.0',
				error: { code: -32600, message: 'Batch requests aren’t supported.' },
				id: null
			},
			{ status: 400 }
		);
	}

	// The caller has already gone (aborted while sign-in and body were being checked): do nothing.
	// A listener on a signal that has already been aborted would never fire.
	if (request.signal.aborted) return new Response(null, { status: 499 });

	const server = buildMcpServer(db, config, caller);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	// If the caller aborts, the server closes: the SDK then sets `extra.signal` of running tools and sends
	// no answer any more. `handleRequest` never returns in that case; this is harmless, because nobody is
	// waiting any more, and after closing nothing holds on to it. The `finally` below therefore runs only
	// if the request is carried through to the end.
	const abandon = () => {
		server.close().catch((error: unknown) => {
			console.error('MCP: the server could not be closed after an abort:', (error as Error)?.name);
		});
	};
	request.signal.addEventListener('abort', abandon, { once: true });
	try {
		await server.connect(transport);
		return await transport.handleRequest(request);
	} finally {
		request.signal.removeEventListener('abort', abandon);
		await server.close();
	}
};

/** 401 with the way to the sign-in (RFC 9728); `error` only if credentials were sent (RFC 6750). */
function unauthorized(
	config: Config,
	hadCredentials: boolean,
	message = 'The key or token is missing or invalid.'
): Response {
	const metadata = new URL('/.well-known/oauth-protected-resource/mcp', config.origin);
	const challenge = `Bearer resource_metadata="${metadata.href}"`;
	return json(
		{ message },
		{
			status: 401,
			headers: {
				'www-authenticate': hadCredentials ? `${challenge}, error="invalid_token"` : challenge
			}
		}
	);
}

export const POST = handler;
export const GET = handler;
export const DELETE = handler;
