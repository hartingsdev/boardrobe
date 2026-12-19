import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runBackup } from '#lib/server/backup.js';
import { openDb } from '#lib/server/db.js';
import { restore } from '../../scripts/restore';
import { count, seed, workspace, writeImages } from '../support/backup';

// How the restore behaves when the file system cannot do something that an ordinary one can: links,
// fsync on folders. For this these tests replace individual functions of `node:fs`; everything else runs
// for real, on real folders.
vi.mock('node:fs', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:fs')>();
	return { ...actual, linkSync: vi.fn(actual.linkSync), fsyncSync: vi.fn(actual.fsyncSync) };
});

const noon = new Date('2026-12-19T12:00:00Z');
const failure = (code: string) => Object.assign(new Error(`path and names: ${code}`), { code });
const real = await vi.importActual<typeof import('node:fs')>('node:fs');

describe('restore on file systems with limitations', () => {
	let w: ReturnType<typeof workspace>;
	let folder: string;
	let target: string;
	beforeEach(async () => {
		vi.mocked(fs.linkSync).mockReset().mockImplementation(real.linkSync);
		vi.mocked(fs.fsyncSync).mockReset().mockImplementation(real.fsyncSync);
		w = workspace();
		target = join(w.root, 'new');
		seed(w.db, { games: 3, plays: 2 });
		writeImages(w.dataDir, { '1/a-large.webp': 'picture-a', '1/a-small.webp': 'picture-k' });
		folder = await runBackup(w.db, w.config, noon);
	});
	afterEach(() => {
		if (w.db.open) w.db.close();
		real.rmSync(w.root, { recursive: true, force: true });
	});

	const check = () => {
		const db = openDb(join(target, 'app.db'));
		try {
			expect([count(db, 'games'), count(db, 'plays')]).toEqual([3, 2]);
			expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		} finally {
			db.close();
		}
		expect(readFileSync(join(target, 'images/1/a-large.webp'), 'utf8')).toBe('picture-a');
		expect(readdirSync(target).sort()).toEqual(['app.db', 'images']);
	};
	/** Folders cannot be flushed to disk (network drive), files can. */
	const foldersRefuseFsync = () =>
		vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
			if (real.fstatSync(fd).isDirectory()) throw failure('EINVAL');
			real.fsyncSync(fd);
		});

	it('also restores if a folder cannot be flushed to disk, and leaves nothing half done', () => {
		foldersRefuseFsync();

		const restored = restore(folder, target);

		expect(restored).toEqual({ games: 3, plays: 2, images: 1 });
		check();
	});

	it('insists that files can be flushed to disk', () => {
		vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
			if (real.fstatSync(fd).isFile()) throw failure('EIO');
			real.fsyncSync(fd);
		});

		expect(() => restore(folder, target)).toThrow(expect.objectContaining({ code: 'EIO' }));

		expect(readdirSync(target)).toEqual([]);
	});

	it('puts the database in place as a copy where the file system has no links', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('EPERM');
		});

		const restored = restore(folder, target);

		expect(restored).toEqual({ games: 3, plays: 2, images: 1 });
		expect(fs.linkSync).toHaveBeenCalledTimes(1);
		check();
		// A file of its own, not a remnant of the work folder.
		expect(statSync(join(target, 'app.db')).nlink).toBe(1);
	});

	it('does not overwrite anything created there in the meantime with the copy either', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('ENOTSUP');
		});
		const late = () => writeFileSync(join(target, 'app.db'), 'created very late');

		expect(() => restore(folder, target, { afterCheck: late })).toThrow(/already contains data/);

		expect(readFileSync(join(target, 'app.db'), 'utf8')).toBe('created very late');
		// The pictures that were already in place are gone again: the target stays as it was.
		expect(readdirSync(target)).toEqual(['app.db']);
	});

	it('leaves no half database behind if the copy fails as well, and takes the pictures away again', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('EPERM');
		});
		// The copy of the database is already in the target, but cannot be flushed to disk.
		vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
			const placed = join(target, 'app.db');
			if (existsSync(placed) && real.fstatSync(fd).ino === real.statSync(placed).ino) throw failure('ENOSPC');
			real.fsyncSync(fd);
		});

		expect(() => restore(folder, target)).toThrow(expect.objectContaining({ code: 'ENOSPC' }));

		expect(readdirSync(target)).toEqual([]);
	});

	it('tries no copy if the link fails for another reason, and takes the pictures away again', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('EIO');
		});

		expect(() => restore(folder, target)).toThrow();

		expect(readdirSync(target)).toEqual([]);
	});

	it('leaves database and pictures in place if something still fails afterwards', () => {
		const after = () => {
			throw failure('EIO');
		};

		expect(() => restore(folder, target, { afterPlace: after })).toThrow(expect.objectContaining({ code: 'EIO' }));

		check();
	});
});
