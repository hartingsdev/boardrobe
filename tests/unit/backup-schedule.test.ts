import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	catchUpNeeded,
	lastDue,
	nextDue,
	startBackupSchedule,
	RETRY_AFTER_MS
} from '#lib/server/backup-schedule.js';

const at = (iso: string) => new Date(iso);
const HOUR = 60 * 60 * 1000;

describe('Due times at 04:00 in Berlin', () => {
	it('are at 03:00 UTC in winter and at 02:00 UTC in summer', () => {
		expect(nextDue(at('2026-12-19T10:00:00Z')).toISOString()).toBe('2026-12-20T03:00:00.000Z');
		expect(nextDue(at('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-02T02:00:00.000Z');
		expect(lastDue(at('2026-12-19T10:00:00Z')).toISOString()).toBe('2026-12-19T03:00:00.000Z');
		expect(lastDue(at('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-01T02:00:00.000Z');
	});

	it('before 04:00 still belong to the previous day and from 04:00 on to today', () => {
		expect(lastDue(at('2026-12-19T02:59:59Z')).toISOString()).toBe('2026-12-18T03:00:00.000Z');
		expect(lastDue(at('2026-12-19T03:00:00Z')).toISOString()).toBe('2026-12-19T03:00:00.000Z');
		expect(nextDue(at('2026-12-19T02:59:59Z')).toISOString()).toBe('2026-12-19T03:00:00.000Z');
		// The due time itself counts as reached; the next one is the one after it.
		expect(nextDue(at('2026-12-19T03:00:00Z')).toISOString()).toBe('2026-12-20T03:00:00.000Z');
	});

	it('stay at 04:00 in Berlin when the clocks change', () => {
		// Daylight saving time begins on 29 Mar 2026: the day has only 23 hours.
		expect(nextDue(at('2026-03-28T10:00:00Z')).toISOString()).toBe('2026-03-29T02:00:00.000Z');
		expect(nextDue(at('2026-03-29T02:00:00Z')).toISOString()).toBe('2026-03-30T02:00:00.000Z');
		expect(nextDue(at('2026-03-28T10:00:00Z')).getTime() - at('2026-03-28T03:00:00Z').getTime()).toBe(23 * HOUR);
		// It ends on 25 Oct 2026: the day has 25 hours.
		expect(nextDue(at('2026-10-24T10:00:00Z')).toISOString()).toBe('2026-10-25T03:00:00.000Z');
		expect(nextDue(at('2026-10-25T03:00:00Z')).toISOString()).toBe('2026-10-26T03:00:00.000Z');
		expect(nextDue(at('2026-10-25T03:00:00Z')).getTime() - at('2026-10-24T02:00:00Z').getTime()).toBe(49 * HOUR);
		// At 04:00 local time everything is right again after the change.
		expect(lastDue(at('2026-03-29T01:30:00Z')).toISOString()).toBe('2026-03-28T03:00:00.000Z');
		expect(lastDue(at('2026-10-25T02:30:00Z')).toISOString()).toBe('2026-10-24T02:00:00.000Z');
	});

	it('roll over the end of a month and a year', () => {
		expect(nextDue(at('2026-12-31T10:00:00Z')).toISOString()).toBe('2027-01-01T03:00:00.000Z');
		expect(lastDue(at('2027-01-01T01:00:00Z')).toISOString()).toBe('2026-12-31T03:00:00.000Z');
		expect(nextDue(at('2028-02-28T10:00:00Z')).toISOString()).toBe('2028-02-29T03:00:00.000Z');
	});
});

describe('catchUpNeeded', () => {
	it('demands a run without a backup and with one that is older than the last due time', () => {
		const now = at('2026-12-19T10:00:00Z'); // the last due time was today at 04:00
		expect(catchUpNeeded(null, now)).toBe(true);
		expect(catchUpNeeded('2026-12-18', now)).toBe(true);
		expect(catchUpNeeded('2026-12-19', now)).toBe(false);
	});

	it('demands nothing before today’s due time if yesterday’s backup is there', () => {
		const now = at('2026-12-19T02:00:00Z'); // 03:00 in Berlin
		expect(catchUpNeeded('2026-12-18', now)).toBe(false);
		expect(catchUpNeeded('2026-12-17', now)).toBe(true);
	});
});

describe('startBackupSchedule', () => {
	const log = { info: vi.fn(), error: vi.fn() };
	beforeEach(() => {
		vi.useFakeTimers();
		log.info.mockReset();
		log.error.mockReset();
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	function start(options: { newest?: string | null; run?: () => Promise<string> } = {}) {
		const run = vi.fn<(now: Date) => Promise<string>>(options.run ?? (async () => '/backup/day'));
		const schedule = startBackupSchedule({
			run,
			newestBackup: async () => options.newest ?? null,
			log
		});
		return { run, schedule };
	}

	it('catches up on a missed run at start-up', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		const { run, schedule } = start({ newest: '2026-12-17' });
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(run).toHaveBeenCalledWith(at('2026-12-19T10:00:00Z'));
		expect(log.info).toHaveBeenCalledWith('The last backup is older than the last due time at 04:00. Catching up now.');
		schedule.stop();
	});

	it('catches up on nothing if the last backup is recent enough, and then runs at 04:00', async () => {
		vi.setSystemTime(at('2026-12-19T02:00:00Z')); // 03:00 in Berlin
		const { run, schedule } = start({ newest: '2026-12-18' });
		await vi.advanceTimersByTimeAsync(0);
		expect(run).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(HOUR - 5000);
		expect(run).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(run).toHaveBeenCalledTimes(1);
		expect(Math.abs(run.mock.calls[0][0].getTime() - at('2026-12-19T03:00:00Z').getTime())).toBeLessThan(5000);
		schedule.stop();
	});

	it('then runs exactly once every day, even across the clock change', async () => {
		vi.setSystemTime(at('2026-03-27T10:00:00Z'));
		const { run, schedule } = start({ newest: '2026-03-27' });
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(4 * 24 * HOUR);
		const times = run.mock.calls.map(([when]) => when.toISOString().slice(0, 13));
		expect(times).toEqual(['2026-03-28T03', '2026-03-29T02', '2026-03-30T02', '2026-03-31T02']);
		schedule.stop();
	});

	it('does not run the same due time twice if the timer fires a few milliseconds early', async () => {
		vi.setSystemTime(at('2026-12-19T02:00:00Z'));
		const clock = Date.now.bind(Date);
		let early = 0;
		vi.spyOn(Date, 'now').mockImplementation(() => clock() - early);
		const { run, schedule } = start({ newest: '2026-12-18' });
		await vi.advanceTimersByTimeAsync(0);
		early = 3; // when the timer fires, Date.now() is 3 ms behind its clock
		await vi.advanceTimersByTimeAsync(HOUR + 2000);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(60 * 1000);
		expect(run).toHaveBeenCalledTimes(1);
		schedule.stop();
	});

	it('logs a failure with the name of the error and tries again after an hour', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		let attempt = 0;
		const { run, schedule } = start({
			newest: '2026-12-17',
			run: async () => {
				attempt += 1;
				if (attempt === 1) throw Object.assign(new Error('Path /secret/Note Home'), { code: 'ENOSPC' });
				return '/backup/day';
			}
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(log.error).toHaveBeenCalledTimes(1);
		const line = String(log.error.mock.calls[0][0]);
		expect(line).toContain('Error');
		expect(line).toContain('ENOSPC');
		// No message of the error: it could contain paths, names or notes.
		expect(line).not.toContain('secret');
		expect(line).not.toContain('Note');

		await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS - 5000);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(run).toHaveBeenCalledTimes(2);
		// After that it goes on at 04:00 again, not hourly.
		await vi.advanceTimersByTimeAsync(5 * HOUR);
		expect(run).toHaveBeenCalledTimes(2);
		schedule.stop();
	});

	it('keeps trying every hour until it works, never later than the next due time', async () => {
		vi.setSystemTime(at('2026-12-19T01:30:00Z'));
		let failing = true;
		const { run, schedule } = start({
			newest: '2026-12-17',
			run: async () => {
				if (failing) throw new RangeError('x');
				return '/backup/day';
			}
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(String(log.error.mock.calls[0][0])).toContain('RangeError');
		await vi.advanceTimersByTimeAsync(HOUR + 1000); // 02:30 UTC
		expect(run).toHaveBeenCalledTimes(2);
		// The due time at 03:00 UTC comes before the third attempt at 03:30 UTC.
		await vi.advanceTimersByTimeAsync(HOUR);
		expect(run.mock.calls.length).toBeGreaterThanOrEqual(3);
		expect(run.mock.calls[2][0].getTime()).toBeLessThan(at('2026-12-19T03:30:00Z').getTime());
		failing = false;
		await vi.advanceTimersByTimeAsync(2 * HOUR);
		const calls = run.mock.calls.length;
		await vi.advanceTimersByTimeAsync(5 * HOUR);
		expect(run).toHaveBeenCalledTimes(calls);
		schedule.stop();
	});

	it('does not start a second run while one is in progress', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		let finish!: () => void;
		const { run, schedule } = start({
			newest: '2026-12-17',
			run: () => new Promise((resolve) => (finish = () => resolve('/backup/day')))
		});
		await vi.advanceTimersByTimeAsync(30 * HOUR);
		expect(run).toHaveBeenCalledTimes(1);
		finish();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(24 * HOUR);
		expect(run).toHaveBeenCalledTimes(2);
		schedule.stop();
	});

	it('stops with stop(), even in the middle of waiting', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		const { run, schedule } = start({ newest: '2026-12-19' });
		await vi.advanceTimersByTimeAsync(0);
		schedule.stop();
		await vi.advanceTimersByTimeAsync(3 * 24 * HOUR);
		expect(run).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not keep a process alive that is shutting down', async () => {
		// Real timers, but always noon: shortly before 04:00 the next due time would not be hours away.
		vi.useRealTimers();
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-15T11:00:00Z') });
		const set = vi.spyOn(globalThis, 'setTimeout');
		const schedule = startBackupSchedule({
			run: async () => '/backup/day',
			newestBackup: async () => new Date().toISOString().slice(0, 10),
			log
		});
		await new Promise((resolve) => setImmediate(resolve));
		// It waits for the next due time, hours away.
		const waiting = set.mock.calls
			.map(([, delay], index) => ({ delay: delay ?? 0, timer: set.mock.results[index].value as NodeJS.Timeout }))
			.filter(({ delay }) => delay > 30 * 60 * 1000);
		expect(waiting.length).toBeGreaterThan(0);
		for (const { timer } of waiting) expect(timer.hasRef()).toBe(false);
		schedule.stop();
		set.mockRestore();
	});
});
