import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import BetterSqlite3 from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runBackup } from '#lib/server/backup.js';
import { restore as restoreHere } from '../../scripts/restore';
import { openDb } from '#lib/server/db.js';
import { count, seed, workspace, writeImages } from '../support/backup';

const script = fileURLToPath(new URL('../../scripts/restore.ts', import.meta.url));
const noon = new Date('2026-12-19T12:00:00Z');

/** Calls the script like `npm run restore`, without npm: one process, one folder, DATA_DIR. */
function restore(args: string[], dataDir: string | undefined) {
	const env: Record<string, string | undefined> = { ...process.env, DATA_DIR: dataDir };
	if (dataDir === undefined) delete env.DATA_DIR;
	const result = spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
	return { status: result.status, out: result.stdout, err: result.stderr };
}

describe('npm run restore', () => {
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

	/** A backup of the work folder with games, plays and pictures. */
	async function backup(games = 3, plays = 2, images: Record<string, string> = { 'a.webp': 'picture-a', 'x/b.webp': 'picture-b' }) {
		seed(w.db, { games, plays });
		writeImages(w.dataDir, images);
		return runBackup(w.db, w.config, noon);
	}

	it('restores into an empty folder and gives the numbers of games, plays and pictures', async () => {
		const folder = await backup(3, 2);
		mkdirSync(target);

		const result = restore([folder], target);

		expect(result.err).toBe('');
		expect(result.status).toBe(0);
		expect(result.out).toContain('3 games, 2 plays, 2 pictures');
		const db = openDb(join(target, 'app.db'));
		expect([count(db, 'games'), count(db, 'plays')]).toEqual([3, 2]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(db.pragma('user_version', { simple: true })).toBe(w.db.pragma('user_version', { simple: true }));
		db.close();
		expect(readFileSync(join(target, 'images/a.webp'), 'utf8')).toBe('picture-a');
		expect(readFileSync(join(target, 'images/x/b.webp'), 'utf8')).toBe('picture-b');
		expect(readdirSync(target).sort()).toEqual(['app.db', 'images']);
	});

	it('creates the target folder if it is missing, and speaks of one game in the singular', async () => {
		const folder = await backup(1, 1, { 'a.webp': 'picture' });
		const result = restore([folder], join(target, 'deep', 'data'));
		expect(result.status).toBe(0);
		expect(result.out).toContain('1 game, 1 play, 1 picture');
	});

	it('counts a picture once, not its two files (large and small)', async () => {
		const id = 'a'.repeat(32);
		const other = 'b'.repeat(32);
		const folder = await backup(1, 1, {
			[`1/${id}-large.webp`]: 'large',
			[`1/${id}-small.webp`]: 'small',
			[`2/${other}-large.webp`]: 'large',
			[`2/${other}-small.webp`]: 'small'
		});
		const result = restore([folder], target);
		expect(result.status).toBe(0);
		expect(result.out).toContain('1 game, 1 play, 2 pictures');
		// All four files are there all the same.
		expect(readdirSync(join(target, 'images/1')).sort()).toEqual([`${id}-large.webp`, `${id}-small.webp`]);
		expect(readdirSync(join(target, 'images/2'))).toHaveLength(2);
	});

	it('also restores a backup without pictures', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon);
		rmSync(join(folder, 'images'), { recursive: true });
		const result = restore([folder], target);
		expect(result.status).toBe(0);
		expect(result.out).toContain('0 pictures');
	});

	it('stops if the target already contains a database, and changes nothing', async () => {
		const folder = await backup();
		mkdirSync(target);
		writeFileSync(join(target, 'app.db'), 'existing data');

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/already contains data/);
		expect(readFileSync(join(target, 'app.db'), 'utf8')).toBe('existing data');
		expect(readdirSync(target)).toEqual(['app.db']);
	});

	it('stops if the target already contains pictures, and changes nothing', async () => {
		const folder = await backup();
		mkdirSync(join(target, 'images'), { recursive: true });
		writeFileSync(join(target, 'images', 'old.webp'), 'existing');

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/already contains data/);
		expect(readdirSync(target)).toEqual(['images']);
		expect(readdirSync(join(target, 'images'))).toEqual(['old.webp']);
	});

	it('stops if the database of the target exists only as a WAL file', async () => {
		const folder = await backup();
		mkdirSync(target);
		writeFileSync(join(target, 'app.db-wal'), 'changes not yet taken over');
		expect(restore([folder], target).status).not.toBe(0);
		expect(readdirSync(target)).toEqual(['app.db-wal']);
	});

	it('accepts a target with an empty images/ and with the backup folder inside it', async () => {
		const folder = await backup();
		// The default for BACKUP_DIR lies in DATA_DIR; that alone is not data.
		const inside = join(target, 'backup', '2026-12-19');
		cpSync(folder, inside, { recursive: true });
		mkdirSync(join(target, 'images'), { recursive: true });

		const result = restore([inside], target);

		expect(result.err).toBe('');
		expect(result.status).toBe(0);
		expect(readdirSync(target).sort()).toEqual(['app.db', 'backup', 'images']);
		expect(readdirSync(join(target, 'images')).sort()).toEqual(['a.webp', 'x']);
		expect(existsSync(join(inside, 'app.db'))).toBe(true);
	});

	it('rejects a backup from a newer version of the app', async () => {
		const folder = await backup();
		const raw = new BetterSqlite3(join(folder, 'app.db'));
		raw.pragma('user_version = 9999');
		raw.close();

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/newer version/);
		expect(existsSync(join(target, 'app.db'))).toBe(false);
		expect(existsSync(target) ? readdirSync(target) : []).toEqual([]);
	});

	it('rejects a damaged database and leaves nothing behind in the target', async () => {
		const folder = await backup();
		// Overwrite pages in the middle of the file: the file still opens, the check raises the alarm.
		const bytes = readFileSync(join(folder, 'app.db'));
		const damaged = Buffer.from(bytes);
		damaged.fill(0xff, 4096 * 2, 4096 * 4);
		writeFileSync(join(folder, 'app.db'), damaged);
		mkdirSync(target);

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/damaged/);
		expect(readdirSync(target)).toEqual([]);
	});

	it('rejects a file that is not a database', async () => {
		const folder = await backup();
		writeFileSync(join(folder, 'app.db'), 'this is not a database');
		mkdirSync(target);
		const result = restore([folder], target);
		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/damaged|not a database/);
		expect(readdirSync(target)).toEqual([]);
	});

	it('rejects a database that does not belong to this app', async () => {
		const folder = await backup();
		rmSync(join(folder, 'app.db'));
		const other = new BetterSqlite3(join(folder, 'app.db'));
		other.exec('CREATE TABLE something (x INTEGER)');
		other.close();
		mkdirSync(target);
		const result = restore([folder], target);
		expect(result.status).not.toBe(0);
		expect(readdirSync(target)).toEqual([]);
	});

	it('names missing arguments clearly and exits with an error code', async () => {
		const folder = await backup();
		mkdirSync(target);
		const none = restore([], target);
		expect(none.status).not.toBe(0);
		expect(none.err).toMatch(/npm run restore -- <folder>/);
		expect(restore([join(w.root, 'does-not-exist')], target).err).toMatch(/does not exist/);
		expect(restore([w.root], target).err).toMatch(/app\.db/);
		expect(restore([folder, 'two'], target).status).not.toBe(0);
		const noTarget = restore([folder], undefined);
		expect(noTarget.status).not.toBe(0);
		expect(noTarget.err).toMatch(/DATA_DIR/);
		expect(readdirSync(target)).toEqual([]);
		expect(statSync(folder).isDirectory()).toBe(true);
	});
	it('rejects a backup with changes in app.db-wal that were not taken over, and says what to do', async () => {
		const folder = await backup();
		mkdirSync(target);
		writeFileSync(join(folder, 'app.db-wal'), 'changes that are not in app.db');

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/app\.db-wal/);
		expect(result.err).toMatch(/sqlite3/);
		expect(result.err).toMatch(/delete/);
		expect(readdirSync(target)).toEqual([]);
	});

	it('likewise rejects a non-empty app.db-journal, but tolerates empty auxiliary files', async () => {
		const folder = await backup();
		mkdirSync(target);
		writeFileSync(join(folder, 'app.db-journal'), 'half a change');
		const refused = restore([folder], target);
		expect(refused.status).not.toBe(0);
		expect(refused.err).toMatch(/app\.db-journal/);
		expect(readdirSync(target)).toEqual([]);

		writeFileSync(join(folder, 'app.db-journal'), '');
		writeFileSync(join(folder, 'app.db-wal'), '');
		const accepted = restore([folder], target);
		expect(accepted.err).toBe('');
		expect(accepted.status).toBe(0);
	});

	it('makes the restore fail if images/ contains a link or a special file, without giving a name', async () => {
		const folder = await backup(1, 1, { '1/a-large.webp': 'picture' });
		symlinkSync('/etc/hostname', join(folder, 'images/1/SecretLink.webp'));
		mkdirSync(target);
		const first = restore([folder], target);
		expect(first.status).not.toBe(0);
		expect(first.err).toMatch(/link|special file/);
		expect(first.err).not.toContain('SecretLink');
		expect(readdirSync(target)).toEqual([]);

		rmSync(join(folder, 'images/1/SecretLink.webp'));
		execFileSync('mkfifo', [join(folder, 'images/1/SecretPipe')]);
		const second = restore([folder], target);
		expect(second.status).not.toBe(0);
		expect(second.err).not.toContain('SecretPipe');
		expect(readdirSync(target)).toEqual([]);
	});

	it('does not take over temporary files of an upload and does not count them', async () => {
		const id = 'a'.repeat(32);
		const folder = await backup(1, 1, {
			[`1/${id}-large.webp`]: 'finished',
			[`1/${id}-small.webp`]: 'finished'
		});
		writeFileSync(join(folder, 'images/1', `.tmp-${'b'.repeat(32)}-large.webp`), 'half');
		const result = restore([folder], target);
		expect(result.status).toBe(0);
		expect(result.out).toContain('1 picture.');
		expect(readdirSync(join(target, 'images/1')).sort()).toEqual([`${id}-large.webp`, `${id}-small.webp`]);
	});

	it('checks the target once more directly before renaming', async () => {
		const folder = await backup();
		mkdirSync(target);
		const created = () => writeFileSync(join(target, 'app.db'), 'created in the meantime');
		expect(() => restoreHere(folder, target, { beforePlace: created })).toThrow(/already contains data/);
		expect(readFileSync(join(target, 'app.db'), 'utf8')).toBe('created in the meantime');
		expect(readdirSync(target)).toEqual(['app.db']);

		rmSync(join(target, 'app.db'));
		const images = () => {
			mkdirSync(join(target, 'images'));
			writeFileSync(join(target, 'images', 'new.webp'), 'created in the meantime');
		};
		expect(() => restoreHere(folder, target, { beforePlace: images })).toThrow(/already contains data/);
		expect(readdirSync(target)).toEqual(['images']);
		expect(readdirSync(join(target, 'images'))).toEqual(['new.webp']);
	});

	it('does not overwrite a database even if it appears only after the second check', async () => {
		const folder = await backup();
		mkdirSync(target);
		const late = () => writeFileSync(join(target, 'app.db'), 'created very late');
		expect(() => restoreHere(folder, target, { afterCheck: late })).toThrow();
		expect(readFileSync(join(target, 'app.db'), 'utf8')).toBe('created very late');
		// The pictures that were already in place are gone again, too: the target stays as it was.
		expect(readdirSync(target)).toEqual(['app.db']);
	});
});
