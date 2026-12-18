import { defineEnvVars } from '@sveltejs/kit/env';

// Alle Variablen sind hier nur als „gelesen“ eingetragen. Prüfung, Standardwerte und Fehlermeldungen
// stehen in `src/lib/server/config.ts`, damit sie auch außerhalb von SvelteKit testbar sind.
const raw = (value: string | undefined) => value;

export const variables = defineEnvVars({
	ORIGIN: { schema: raw },
	DATA_DIR: { schema: raw },
	BACKUP_DIR: { schema: raw },
	OIDC_ISSUER: { schema: raw },
	OIDC_CLIENT_ID: { schema: raw },
	OIDC_CLIENT_SECRET: { schema: raw },
	MCP_AUDIENCES: { schema: raw },
	SESSION_SECRET: { schema: raw },
	BGG_TOKEN: { schema: raw },
	BGG_AI_ALLOWED: { schema: raw }
});
