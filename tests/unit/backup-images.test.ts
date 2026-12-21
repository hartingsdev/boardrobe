import { existsSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runBackup } from '#lib/server/backup.js';
import { openDb } from '#lib/server/db.js';
import { removeOrphans, saveImage } from '#lib/server/images.js';
import { ownerOf } from '#lib/server/scope.js';
import { count, seed, workspace } from '../support/backup';
import { picture } from '../support/pictures';

// Backup, restore and the clearing away of orphaned pictures at start-up (src/lib/server/images.ts) work
// on the same files. A restored backup must not lose a picture in the process, and temporary files of an
// upload belong in no backup.
const script = fileURLToPath(new URL('../../scripts/restore.ts', import.meta.url));
const noon = new Date('2026-12-19T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('Backup, restore and orphaned pictures', () => {
	let w: ReturnType<typeof workspace>;
	let target: string;
	beforeEach(() => {
		w = workspace();
		target = join(w.root, 'new');
	});
	afterEach(() => {
		if (w.db.open) w.db.close();
		rmSync(w.root, { recursive: true, force: true });
	});

	const age = (path: string, days: number) => {
		const when = new Date(Date.now() - days * DAY);
		utimesSync(path, when, when);
	};

	/** Two games with real pictures (through `saveImage`), an upload in the middle of writing, an old orphan. */
	async function fixture() {
		seed(w.db, { games: 2, plays: 0 });
		const games = w.db.prepare('SELECT id FROM games ORDER BY id').pluck().all() as number[];
		const ids = [] as string[];
		for (const game of games) ids.push(await saveImage(w.db, w.config, ownerOf(1), game, await picture('jpeg')));
		const folder = join(w.dataDir, 'images', '1');
		const orphan = `${'a'.repeat(32)}-large.webp`;
		writeFileSync(join(folder, orphan), 'orphaned');
		age(join(folder, orphan), 30);
		const temporary = `.tmp-${'b'.repeat(32)}-large.webp`;
		writeFileSync(join(folder, temporary), 'half written');
		return { ids, folder, orphan, temporary };
	}

	const restoreTo = (folder: string) =>
		spawnSync(process.execPath, [script, folder], { env: { ...process.env, DATA_DIR: target }, encoding: 'utf8' });

	it('does not include temporary files of an upload in progress in the backup', async () => {
		const { ids, orphan, temporary } = await fixture();
		const folder = await runBackup(w.db, w.config, noon);
		const saved = readdirSync(join(folder, 'images/1'));
		expect(saved).not.toContain(temporary);
		expect(saved.sort()).toEqual([orphan, ...ids.flatMap((id) => [`${id}-large.webp`, `${id}-small.webp`])].sort());
	});

	it('loses no picture to the clearing up at start-up after a restore, not even after days', async () => {
		const { ids, orphan } = await fixture();
		const folder = await runBackup(w.db, w.config, noon);
		const result = restoreTo(folder);
		expect(result.status).toBe(0);
		expect(result.stderr).toBe('');
		expect(result.stdout).toContain('2 games, 0 plays, 3 pictures');

		const db = openDb(join(target, 'app.db'));
		const config = { dataDir: target };
		const files = () => readdirSync(join(target, 'images/1')).sort();
		const referenced = ids.flatMap((id) => [`${id}-large.webp`, `${id}-small.webp`]);
		expect(count(db, 'games')).toBe(2);

		// At the first start: the files have only just been created, the orphan too, so nothing gets lost.
		expect(await removeOrphans(db, config)).toBe(0);
		expect(files()).toEqual([orphan, ...referenced].sort());
		// Later the clearing up removes only the orphan, never a picture that a game points to.
		expect(await removeOrphans(db, config, new Date(Date.now() + 5 * DAY))).toBe(1);
		expect(files()).toEqual(referenced.sort());
		expect(existsSync(join(target, 'images/1', orphan))).toBe(false);
		db.close();
	});

	it('gives the restored files the time of the restore, not that of the backup', async () => {
		const { orphan } = await fixture();
		const folder = await runBackup(w.db, w.config, noon);
		// A backup from the server that has been lying around for a long time.
		for (const name of readdirSync(join(folder, 'images/1'))) age(join(folder, 'images/1', name), 60);
		expect(restoreTo(folder).status).toBe(0);

		const db = openDb(join(target, 'app.db'));
		expect(await removeOrphans(db, { dataDir: target })).toBe(0);
		expect(existsSync(join(target, 'images/1', orphan))).toBe(true);
		db.close();
	});
});
