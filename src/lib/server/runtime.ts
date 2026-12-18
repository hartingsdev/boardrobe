import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as env from '$app/env/private';
import { loadConfig, type Config } from '#lib/server/config.js';
import { openDb, type Database } from '#lib/server/db.js';

export interface Runtime {
	config: Config;
	db: Database;
}

let runtime: Runtime | undefined;

/** Konfiguration und Datenbank der laufenden Anwendung; wird beim ersten Aufruf angelegt. */
export function getRuntime(): Runtime {
	if (!runtime) {
		const config = loadConfig(env);
		mkdirSync(config.dataDir, { recursive: true });
		runtime = { config, db: openDb(join(config.dataDir, 'app.db')) };
	}
	return runtime;
}
