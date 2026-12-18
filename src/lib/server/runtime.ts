import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as env from '$app/env/private';
import { loadConfig, type Config } from './config';
import { openDb, type Database } from './db';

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
