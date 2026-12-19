import { existsSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runBackup } from '#lib/server/backup.js';
import { openDb } from '#lib/server/db.js';
import { removeOrphans, saveImage } from '#lib/server/images.js';
import { count, seed, workspace } from '../support/backup';
import { picture } from '../support/pictures';

// Sicherung, Wiederherstellung und das Aufräumen verwaister Bilder beim Start (src/lib/server/images.ts)
// arbeiten an denselben Dateien. Eine wiederhergestellte Sicherung darf dabei kein Bild verlieren, und
// vorläufige Dateien eines Uploads gehören in keine Sicherung.
const script = fileURLToPath(new URL('../../scripts/restore.ts', import.meta.url));
const noon = new Date('2026-12-19T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('Sicherung, Wiederherstellung und verwaiste Bilder', () => {
	let w: ReturnType<typeof workspace>;
	let target: string;
	beforeEach(() => {
		w = workspace();
		target = join(w.root, 'neu');
	});
	afterEach(() => {
		if (w.db.open) w.db.close();
		rmSync(w.root, { recursive: true, force: true });
	});

	const age = (path: string, days: number) => {
		const when = new Date(Date.now() - days * DAY);
		utimesSync(path, when, when);
	};

	/** Zwei Spiele mit echten Bildern (über `saveImage`), ein Upload mitten im Schreiben, eine alte Verwaiste. */
	async function fixture() {
		seed(w.db, { games: 2, plays: 0 });
		const games = w.db.prepare('SELECT id FROM games ORDER BY id').pluck().all() as number[];
		const ids = [] as string[];
		for (const game of games) ids.push(await saveImage(w.db, w.config, 1, game, await picture('jpeg')));
		const folder = join(w.dataDir, 'images', '1');
		const orphan = `${'a'.repeat(32)}-gross.webp`;
		writeFileSync(join(folder, orphan), 'verwaist');
		age(join(folder, orphan), 30);
		const temporary = `.tmp-${'b'.repeat(32)}-gross.webp`;
		writeFileSync(join(folder, temporary), 'halb geschrieben');
		return { ids, folder, orphan, temporary };
	}

	const restoreTo = (folder: string) =>
		spawnSync(process.execPath, [script, folder], { env: { ...process.env, DATA_DIR: target }, encoding: 'utf8' });

	it('nimmt vorläufige Dateien eines laufenden Uploads nicht in die Sicherung auf', async () => {
		const { ids, orphan, temporary } = await fixture();
		const folder = await runBackup(w.db, w.config, noon);
		const saved = readdirSync(join(folder, 'images/1'));
		expect(saved).not.toContain(temporary);
		expect(saved.sort()).toEqual([orphan, ...ids.flatMap((id) => [`${id}-gross.webp`, `${id}-klein.webp`])].sort());
	});

	it('verliert nach dem Wiederherstellen kein Bild an das Aufräumen beim Start, auch nicht nach Tagen', async () => {
		const { ids, orphan } = await fixture();
		const folder = await runBackup(w.db, w.config, noon);
		const result = restoreTo(folder);
		expect(result.status).toBe(0);
		expect(result.stderr).toBe('');
		expect(result.stdout).toContain('2 Spiele, 0 Partien, 3 Bilder');

		const db = openDb(join(target, 'app.db'));
		const config = { dataDir: target };
		const files = () => readdirSync(join(target, 'images/1')).sort();
		const referenced = ids.flatMap((id) => [`${id}-gross.webp`, `${id}-klein.webp`]);
		expect(count(db, 'games')).toBe(2);

		// Beim ersten Start: Die Dateien sind gerade erst entstanden, auch die Verwaiste, nichts geht verloren.
		expect(await removeOrphans(db, config)).toBe(0);
		expect(files()).toEqual([orphan, ...referenced].sort());
		// Später räumt das Aufräumen nur die Verwaiste ab, nie ein Bild, auf das ein Spiel zeigt.
		expect(await removeOrphans(db, config, new Date(Date.now() + 5 * DAY))).toBe(1);
		expect(files()).toEqual(referenced.sort());
		expect(existsSync(join(target, 'images/1', orphan))).toBe(false);
		db.close();
	});

	it('gibt den wiederhergestellten Dateien die Zeit der Wiederherstellung, nicht die der Sicherung', async () => {
		const { orphan } = await fixture();
		const folder = await runBackup(w.db, w.config, noon);
		// Eine Sicherung vom Server, die schon lange liegt.
		for (const name of readdirSync(join(folder, 'images/1'))) age(join(folder, 'images/1', name), 60);
		expect(restoreTo(folder).status).toBe(0);

		const db = openDb(join(target, 'app.db'));
		expect(await removeOrphans(db, { dataDir: target })).toBe(0);
		expect(existsSync(join(target, 'images/1', orphan))).toBe(true);
		db.close();
	});
});
