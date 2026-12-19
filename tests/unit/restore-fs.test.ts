import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runBackup } from '#lib/server/backup.js';
import { openDb } from '#lib/server/db.js';
import { restore } from '../../scripts/restore';
import { count, seed, workspace, writeImages } from '../support/backup';

// Wie sich die Wiederherstellung verhält, wenn das Dateisystem etwas nicht kann, das ein gewöhnliches
// kann: Links, fsync auf Ordnern. Dafür tauschen diese Tests einzelne Funktionen von `node:fs` aus; alles
// andere läuft echt, auf echten Ordnern.
vi.mock('node:fs', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:fs')>();
	return { ...actual, linkSync: vi.fn(actual.linkSync), fsyncSync: vi.fn(actual.fsyncSync) };
});

const noon = new Date('2026-12-19T12:00:00Z');
const failure = (code: string) => Object.assign(new Error(`Pfad und Namen: ${code}`), { code });
const real = await vi.importActual<typeof import('node:fs')>('node:fs');

describe('restore auf Dateisystemen mit Einschränkungen', () => {
	let w: ReturnType<typeof workspace>;
	let folder: string;
	let target: string;
	beforeEach(async () => {
		vi.mocked(fs.linkSync).mockReset().mockImplementation(real.linkSync);
		vi.mocked(fs.fsyncSync).mockReset().mockImplementation(real.fsyncSync);
		w = workspace();
		target = join(w.root, 'neu');
		seed(w.db, { games: 3, plays: 2 });
		writeImages(w.dataDir, { '1/a-gross.webp': 'bild-a', '1/a-klein.webp': 'bild-k' });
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
		expect(readFileSync(join(target, 'images/1/a-gross.webp'), 'utf8')).toBe('bild-a');
		expect(readdirSync(target).sort()).toEqual(['app.db', 'images']);
	};
	/** Ordner lassen sich nicht auf den Datenträger schreiben (Netzlaufwerk), Dateien schon. */
	const foldersRefuseFsync = () =>
		vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
			if (real.fstatSync(fd).isDirectory()) throw failure('EINVAL');
			real.fsyncSync(fd);
		});

	it('stellt auch her, wenn sich ein Ordner nicht auf den Datenträger schreiben lässt, und lässt nichts halb liegen', () => {
		foldersRefuseFsync();

		const restored = restore(folder, target);

		expect(restored).toEqual({ games: 3, plays: 2, images: 1 });
		check();
	});

	it('besteht darauf, dass sich Dateien auf den Datenträger schreiben lassen', () => {
		vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
			if (real.fstatSync(fd).isFile()) throw failure('EIO');
			real.fsyncSync(fd);
		});

		expect(() => restore(folder, target)).toThrow(expect.objectContaining({ code: 'EIO' }));

		expect(readdirSync(target)).toEqual([]);
	});

	it('legt die Datenbank als Kopie an ihren Platz, wo das Dateisystem keine Links kennt', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('EPERM');
		});

		const restored = restore(folder, target);

		expect(restored).toEqual({ games: 3, plays: 2, images: 1 });
		expect(fs.linkSync).toHaveBeenCalledTimes(1);
		check();
		// Eine eigene Datei, kein Rest des Arbeitsordners.
		expect(statSync(join(target, 'app.db')).nlink).toBe(1);
	});

	it('überschreibt auch bei der Kopie nichts, was dort inzwischen angelegt wurde', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('ENOTSUP');
		});
		const late = () => writeFileSync(join(target, 'app.db'), 'ganz spät angelegt');

		expect(() => restore(folder, target, { afterCheck: late })).toThrow(/enthält schon Daten/);

		expect(readFileSync(join(target, 'app.db'), 'utf8')).toBe('ganz spät angelegt');
		// Die Bilder, die schon an ihrem Platz waren, sind wieder weg: Das Ziel bleibt, wie es war.
		expect(readdirSync(target)).toEqual(['app.db']);
	});

	it('hinterlässt keine halbe Datenbank, wenn auch die Kopie scheitert, und nimmt die Bilder wieder weg', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('EPERM');
		});
		// Die Kopie der Datenbank liegt schon im Ziel, lässt sich aber nicht auf den Datenträger schreiben.
		vi.mocked(fs.fsyncSync).mockImplementation((fd) => {
			const placed = join(target, 'app.db');
			if (existsSync(placed) && real.fstatSync(fd).ino === real.statSync(placed).ino) throw failure('ENOSPC');
			real.fsyncSync(fd);
		});

		expect(() => restore(folder, target)).toThrow(expect.objectContaining({ code: 'ENOSPC' }));

		expect(readdirSync(target)).toEqual([]);
	});

	it('versucht keine Kopie, wenn der Link aus einem anderen Grund scheitert, und nimmt die Bilder wieder weg', () => {
		vi.mocked(fs.linkSync).mockImplementation(() => {
			throw failure('EIO');
		});

		expect(() => restore(folder, target)).toThrow();

		expect(readdirSync(target)).toEqual([]);
	});

	it('lässt Datenbank und Bilder stehen, wenn danach noch etwas scheitert', () => {
		const after = () => {
			throw failure('EIO');
		};

		expect(() => restore(folder, target, { afterPlace: after })).toThrow(expect.objectContaining({ code: 'EIO' }));

		check();
	});
});
