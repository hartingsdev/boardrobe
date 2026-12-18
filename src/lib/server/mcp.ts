import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Caller } from '#lib/server/auth/bearer.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

/** Der MCP-Server für genau eine Anfrage von `caller`. */
export function buildMcpServer(_db: Database, _config: Config, caller: Caller): McpServer {
	const server = new McpServer({ name: 'brettspiele', title: 'Brettspiele', version: '1.0.0' });

	server.registerTool(
		'verbindung_pruefen',
		{
			title: 'Verbindung prüfen',
			description:
				'Prüft, ob die Verbindung zur Brettspiel-App steht und ob dieser Zugang schreiben darf.',
			inputSchema: {},
			outputSchema: { ok: z.boolean(), schreiben: z.boolean() },
			annotations: { readOnlyHint: true, openWorldHint: false }
		},
		() => {
			const result = { ok: true, schreiben: !caller.readOnly };
			return {
				content: [{ type: 'text', text: JSON.stringify(result) }],
				structuredContent: result
			};
		}
	);

	return server;
}
