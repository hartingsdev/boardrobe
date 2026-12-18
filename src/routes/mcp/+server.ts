import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { json } from '@sveltejs/kit';
import { authenticateBearer, type Caller } from '#lib/server/auth/bearer.js';
import { ProviderError } from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import { buildMcpServer } from '#lib/server/mcp.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

const CLAUDE_ORIGIN = 'https://claude.ai';

/**
 * MCP über Streamable HTTP, ohne Sitzungen: jede Anfrage bekommt ihren eigenen Server. Zugang nur
 * mit Schlüssel oder Zugriffstoken, nie über das Sitzungscookie der Weboberfläche.
 */
const handler: RequestHandler = async ({ request }) => {
	const { config, db } = getRuntime();

	// Browser nennen die aufrufende Seite. Fremde Seiten sollen den Dienst nicht benutzen.
	const origin = request.headers.get('origin');
	if (origin !== null && origin !== config.origin.origin && origin !== CLAUDE_ORIGIN) {
		return json({ message: 'Anfragen von dieser Seite sind nicht erlaubt.' }, { status: 403 });
	}

	const authorization = request.headers.get('authorization');
	let caller: Caller | null;
	try {
		caller = await authenticateBearer(db, config, authorization);
	} catch (problem) {
		if (!(problem instanceof ProviderError)) throw problem;
		console.error('MCP-Zugang nicht prüfbar:', problem.message);
		return json(
			{ message: 'Der Anmeldedienst ist gerade nicht erreichbar. Bitte versuche es später noch einmal.' },
			{ status: 503 }
		);
	}
	if (!caller) return unauthorized(config, authorization !== null);

	// Ohne Sitzungen gibt es weder einen Ereignisstrom (GET) noch etwas zu beenden (DELETE).
	if (request.method !== 'POST') {
		return json({ message: 'Nur POST ist erlaubt.' }, { status: 405, headers: { allow: 'POST' } });
	}

	// Sammelanfragen (JSON-Arrays) kennt das Protokoll seit 2025-06-18 nicht mehr. Ohnehin bliebe
	// eine Anfrage, die im selben Aufruf per `notifications/cancelled` abgebrochen wird, ohne Antwort.
	// Ungültiges JSON beantwortet der Transport selbst.
	const body: unknown = await request.clone().json().catch(() => undefined);
	if (Array.isArray(body)) {
		return json(
			{
				jsonrpc: '2.0',
				error: { code: -32600, message: 'Sammelanfragen werden nicht unterstützt.' },
				id: null
			},
			{ status: 400 }
		);
	}

	// Der Aufrufer ist schon weg (Abbruch, während Anmeldung und Body geprüft wurden): nichts tun.
	// Ein Listener auf ein bereits abgebrochenes Signal würde nie ausgelöst.
	if (request.signal.aborted) return new Response(null, { status: 499 });

	const server = buildMcpServer(db, config, caller);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	// Bricht der Aufrufer ab, schließt der Server: Das SDK setzt dann `extra.signal` laufender
	// Werkzeuge und schickt keine Antwort mehr. `handleRequest` kehrt in diesem Fall nie zurück; das
	// ist harmlos, denn niemand wartet mehr, und nach dem Schließen hält nichts mehr daran fest. Das
	// `finally` unten läuft deshalb nur, wenn die Anfrage zu Ende geführt wird.
	const abandon = () => {
		server.close().catch((error: unknown) => {
			console.error('MCP: Server ließ sich nach Abbruch nicht schließen:', (error as Error)?.name);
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

/** 401 mit dem Weg zur Anmeldung (RFC 9728); `error` nur, wenn Zugangsdaten dabei waren (RFC 6750). */
function unauthorized(config: Config, hadCredentials: boolean): Response {
	const metadata = new URL('/.well-known/oauth-protected-resource/mcp', config.origin);
	const challenge = `Bearer resource_metadata="${metadata.href}"`;
	return json(
		{ message: 'Der Zugang fehlt oder ist ungültig.' },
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
