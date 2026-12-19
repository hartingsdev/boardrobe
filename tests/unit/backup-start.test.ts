import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Database } from '#lib/server/db.js';

vi.mock('#lib/server/backup.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/backup.js')>()),
	checkBackupDir: vi.fn(),
	listBackups: vi.fn(),
	runBackup: vi.fn()
}));

import { checkBackupDir, listBackups, runBackup } from '#lib/server/backup.js';
import { startBackups } from '#lib/server/backup-schedule.js';

const runtime = { db: {} as Database, config: { dataDir: '/data', backupDir: '/backup' } };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('startBackups', () => {
	let error: MockInstance<typeof console.error>;
	beforeEach(() => {
		vi.mocked(checkBackupDir).mockReset().mockResolvedValue(null);
		vi.mocked(listBackups).mockReset().mockResolvedValue([]);
		vi.mocked(runBackup).mockReset().mockResolvedValue('/backup/2026-12-19');
		error = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'info').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('sichert beim Start, wenn es noch keine Sicherung gibt, und bleibt sonst still', async () => {
		const schedule = startBackups(runtime);
		await settle();
		expect(runBackup).toHaveBeenCalledTimes(1);
		expect(runBackup).toHaveBeenCalledWith(runtime.db, runtime.config, expect.any(Date), { log: console });
		expect(error).not.toHaveBeenCalled();
		schedule.stop();
	});

	it('meldet BACKUP_DIR in den Bildern deutlich und sichert nicht', async () => {
		vi.mocked(checkBackupDir).mockResolvedValue('inside-images');
		const schedule = startBackups(runtime);
		await settle();
		expect(error).toHaveBeenCalledTimes(1);
		expect(String(error.mock.calls[0][0])).toMatch(/BACKUP_DIR liegt in DATA_DIR\/images/);
		expect(runBackup).not.toHaveBeenCalled();
		schedule.stop();
	});

	it('meldet einen nicht beschreibbaren BACKUP_DIR deutlich und versucht es trotzdem', async () => {
		vi.mocked(checkBackupDir).mockResolvedValue('not-writable');
		vi.mocked(runBackup).mockRejectedValue(Object.assign(new Error('Pfad'), { code: 'EACCES' }));
		const schedule = startBackups(runtime);
		await settle();
		const lines = error.mock.calls.map(([line]) => String(line));
		expect(lines[0]).toMatch(/In BACKUP_DIR lässt sich nichts schreiben/);
		expect(lines[1]).toMatch(/Sicherung fehlgeschlagen: Error EACCES/);
		expect(runBackup).toHaveBeenCalledTimes(1);
		schedule.stop();
	});

	it('lässt die App weiterlaufen, wenn schon die Prüfung scheitert', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			vi.mocked(checkBackupDir).mockRejectedValue(new TypeError('Pfad /geheim'));
			const schedule = startBackups(runtime);
			await settle();
			expect(unhandled).not.toHaveBeenCalled();
			expect(error).toHaveBeenCalledTimes(1);
			expect(String(error.mock.calls[0][0])).toContain('TypeError');
			expect(String(error.mock.calls[0][0])).not.toContain('geheim');
			schedule.stop();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	it('hört auf, wenn der Server sich beendet', async () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
			vi.mocked(listBackups).mockResolvedValue(['2026-12-19']);
			startBackups(runtime);
			await vi.advanceTimersByTimeAsync(0);
			expect(vi.getTimerCount()).toBe(1); // wartet auf 04:00 Uhr
			process.emit('sveltekit:shutdown' as never);
			expect(vi.getTimerCount()).toBe(0);
			await vi.advanceTimersByTimeAsync(48 * 60 * 60 * 1000);
			expect(runBackup).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});
