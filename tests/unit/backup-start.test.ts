import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

vi.mock('#lib/server/backup.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/backup.js')>()),
	checkBackupDir: vi.fn(),
	listBackups: vi.fn(),
	runBackup: vi.fn()
}));

import { createLink } from '#lib/server/auth/links.js';
import { checkBackupDir, listBackups, runBackup } from '#lib/server/backup.js';
import { startBackups } from '#lib/server/backup-schedule.js';
import { testDb } from '../support/db';

const { db, a } = testDb();
const runtime = { db, config: { dataDir: '/data', backupDir: '/backup' } };
/** Everything here is mocked and goes on in microtasks: they are all done, and unhandled rejections reported, before this. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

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

	it('backs up at start-up if there is no backup yet, and otherwise stays quiet', async () => {
		const schedule = startBackups(runtime);
		await settle();
		expect(runBackup).toHaveBeenCalledTimes(1);
		expect(runBackup).toHaveBeenCalledWith(runtime.db, runtime.config, expect.any(Date), { log: console });
		expect(error).not.toHaveBeenCalled();
		schedule.stop();
	});

	it('deletes expired links first, every day, so that they are not in the backup either', async () => {
		const links = () => db.prepare('SELECT expires_on FROM share_links ORDER BY id').pluck().all();
		const inBackup: unknown[] = [];
		vi.mocked(runBackup).mockImplementation(async () => {
			inBackup.push(links());
			return '/backup/x';
		});
		vi.mocked(listBackups).mockResolvedValue(['2026-12-19']);
		vi.useFakeTimers({ now: new Date('2026-12-19T10:00:00Z') });
		try {
			for (const lifetime of ['7', 'none']) createLink(db, a, { note: '', shownName: '', lifetime }, new Date('2026-12-14T10:00:00Z'));
			const schedule = startBackups(runtime);
			await vi.advanceTimersByTimeAsync(48 * 60 * 60 * 1000);
			expect(inBackup).toEqual([['2026-12-20', null], [null]]);
			schedule.stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it('reports BACKUP_DIR inside the pictures clearly and does not back up', async () => {
		vi.mocked(checkBackupDir).mockResolvedValue('inside-images');
		const schedule = startBackups(runtime);
		await settle();
		expect(error).toHaveBeenCalledTimes(1);
		expect(String(error.mock.calls[0][0])).toMatch(/BACKUP_DIR lies in DATA_DIR\/images/);
		expect(runBackup).not.toHaveBeenCalled();
		schedule.stop();
	});

	it('reports a BACKUP_DIR that cannot be written to clearly and tries anyway', async () => {
		vi.mocked(checkBackupDir).mockResolvedValue('not-writable');
		vi.mocked(runBackup).mockRejectedValue(Object.assign(new Error('Path'), { code: 'EACCES' }));
		const schedule = startBackups(runtime);
		await settle();
		const lines = error.mock.calls.map(([line]) => String(line));
		expect(lines[0]).toMatch(/BACKUP_DIR cannot be written to/);
		expect(lines[1]).toMatch(/Backup failed: Error EACCES/);
		expect(runBackup).toHaveBeenCalledTimes(1);
		schedule.stop();
	});

	it('lets the app keep running if even the check fails', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			vi.mocked(checkBackupDir).mockRejectedValue(new TypeError('Path /secret'));
			const schedule = startBackups(runtime);
			await settle();
			expect(unhandled).not.toHaveBeenCalled();
			expect(error).toHaveBeenCalledTimes(1);
			expect(String(error.mock.calls[0][0])).toContain('TypeError');
			expect(String(error.mock.calls[0][0])).not.toContain('secret');
			schedule.stop();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	it('stops when the server shuts down', async () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
			vi.mocked(listBackups).mockResolvedValue(['2026-12-19']);
			startBackups(runtime);
			await vi.advanceTimersByTimeAsync(0);
			expect(vi.getTimerCount()).toBe(1); // waiting for 04:00
			process.emit('sveltekit:shutdown' as never);
			expect(vi.getTimerCount()).toBe(0);
			await vi.advanceTimersByTimeAsync(48 * 60 * 60 * 1000);
			expect(runBackup).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});
