import { defineEnvVars } from '@sveltejs/kit/env';

// All variables are only listed as “read” here. Checks, defaults and error messages are in
// `src/lib/server/config.ts`, so that they can be tested outside SvelteKit too.
const raw = (value: string | undefined) => value;

export const variables = defineEnvVars({
	ORIGIN: { schema: raw },
	DATA_DIR: { schema: raw },
	BACKUP_DIR: { schema: raw },
	OIDC_ISSUER: { schema: raw },
	OIDC_CLIENT_ID: { schema: raw },
	OIDC_CLIENT_SECRET: { schema: raw },
	MCP_AUDIENCES: { schema: raw },
	MCP_OIDC_ISSUER: { schema: raw },
	MCP_OIDC_CLIENT_ID: { schema: raw },
	MCP_ACCEPT_WEB_CLIENT: { schema: raw },
	SESSION_SECRET: { schema: raw }
});
