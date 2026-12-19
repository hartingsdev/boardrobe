import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDb, type Database } from '#lib/server/db.js';

/** Dieser Hash gehört zu einer Sitzung und darf in keiner Sicherung stehen. */
export const SESSION_HASH = 'sitzung-hash-0123456789abcdef0123456789abcdef0123456789abcdef0123456789ab';
/** Dieser Hash gehört zu einem Schlüssel und bleibt in der Sicherung, damit Schlüssel weiter gelten. */
export const KEY_HASH = 'schluessel-hash-0123456789abcdef0123456789abcdef0123456789abcdef01234567';

/** Ein Arbeitsordner mit `data/` (Datenbank `app.db`) und dem Ziel `backup/` für Sicherungen. */
export function workspace() {
	const root = mkdtempSync(join(tmpdir(), 'brettspiele-sicherung-'));
	const dataDir = join(root, 'data');
	mkdirSync(dataDir, { recursive: true });
	const db = openDb(join(dataDir, 'app.db'));
	return { root, dataDir, backupDir: join(root, 'backup'), config: { dataDir, backupDir: join(root, 'backup') }, db };
}

/** Legt ein Konto mit Spielen, Partien, einer Sitzung und einem Schlüssel an. */
export function seed(db: Database, { games = 3, plays = 2 } = {}): void {
	const account = Number(
		db.prepare("INSERT INTO accounts (issuer, sub) VALUES ('https://id.test', 'konto') RETURNING id").pluck().get()
	);
	const location = Number(
		db
			.prepare("INSERT INTO locations (account_id, name, name_key) VALUES (?, 'Zuhause', 'zuhause') RETURNING id")
			.pluck()
			.get(account)
	);
	for (let index = 1; index <= games; index += 1) {
		db.prepare('INSERT INTO games (account_id, title, title_key, location_id) VALUES (?, ?, ?, ?)').run(
			account,
			`Spiel ${index}`,
			`spiel ${index}`,
			location
		);
	}
	const firstGame = Number(db.prepare('SELECT MIN(id) FROM games').pluck().get());
	for (let index = 1; index <= plays; index += 1) {
		db.prepare("INSERT INTO plays (account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')").run(account, firstGame);
	}
	db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(
		SESSION_HASH,
		account,
		'2999-01-01T00:00:00.000Z'
	);
	db.prepare('INSERT INTO api_keys (account_id, name, key_hash) VALUES (?, ?, ?)').run(account, 'Skript', KEY_HASH);
}

/** Schreibt Bilddateien unter `<dataDir>/images`; Namen mit „/“ ergeben Unterordner. */
export function writeImages(dataDir: string, files: Record<string, string>): void {
	for (const [name, content] of Object.entries(files)) {
		const path = join(dataDir, 'images', name);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
	}
}

export const count = (db: Database, table: string): number =>
	Number(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get());
