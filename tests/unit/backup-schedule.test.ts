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

describe('Termine um 04:00 Uhr in Berlin', () => {
	it('liegen im Winter um 03:00 UTC und im Sommer um 02:00 UTC', () => {
		expect(nextDue(at('2026-12-19T10:00:00Z')).toISOString()).toBe('2026-12-20T03:00:00.000Z');
		expect(nextDue(at('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-02T02:00:00.000Z');
		expect(lastDue(at('2026-12-19T10:00:00Z')).toISOString()).toBe('2026-12-19T03:00:00.000Z');
		expect(lastDue(at('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-01T02:00:00.000Z');
	});

	it('gehören vor 04:00 Uhr noch zum Vortag und ab 04:00 Uhr zum heutigen', () => {
		expect(lastDue(at('2026-12-19T02:59:59Z')).toISOString()).toBe('2026-12-18T03:00:00.000Z');
		expect(lastDue(at('2026-12-19T03:00:00Z')).toISOString()).toBe('2026-12-19T03:00:00.000Z');
		expect(nextDue(at('2026-12-19T02:59:59Z')).toISOString()).toBe('2026-12-19T03:00:00.000Z');
		// Der Termin selbst zählt als erreicht; der nächste ist der folgende.
		expect(nextDue(at('2026-12-19T03:00:00Z')).toISOString()).toBe('2026-12-20T03:00:00.000Z');
	});

	it('bleiben um 04:00 Uhr Berlin, wenn die Uhr umgestellt wird', () => {
		// Sommerzeit beginnt am 29.03.2026: Der Tag hat nur 23 Stunden.
		expect(nextDue(at('2026-03-28T10:00:00Z')).toISOString()).toBe('2026-03-29T02:00:00.000Z');
		expect(nextDue(at('2026-03-29T02:00:00Z')).toISOString()).toBe('2026-03-30T02:00:00.000Z');
		expect(nextDue(at('2026-03-28T10:00:00Z')).getTime() - at('2026-03-28T03:00:00Z').getTime()).toBe(23 * HOUR);
		// Sie endet am 25.10.2026: Der Tag hat 25 Stunden.
		expect(nextDue(at('2026-10-24T10:00:00Z')).toISOString()).toBe('2026-10-25T03:00:00.000Z');
		expect(nextDue(at('2026-10-25T03:00:00Z')).toISOString()).toBe('2026-10-26T03:00:00.000Z');
		expect(nextDue(at('2026-10-25T03:00:00Z')).getTime() - at('2026-10-24T02:00:00Z').getTime()).toBe(49 * HOUR);
		// Um 04:00 Uhr Ortszeit stimmt es nach der Umstellung wieder.
		expect(lastDue(at('2026-03-29T01:30:00Z')).toISOString()).toBe('2026-03-28T03:00:00.000Z');
		expect(lastDue(at('2026-10-25T02:30:00Z')).toISOString()).toBe('2026-10-24T02:00:00.000Z');
	});

	it('rollen über Monats- und Jahresende', () => {
		expect(nextDue(at('2026-12-31T10:00:00Z')).toISOString()).toBe('2027-01-01T03:00:00.000Z');
		expect(lastDue(at('2027-01-01T01:00:00Z')).toISOString()).toBe('2026-12-31T03:00:00.000Z');
		expect(nextDue(at('2028-02-28T10:00:00Z')).toISOString()).toBe('2028-02-29T03:00:00.000Z');
	});
});

describe('catchUpNeeded', () => {
	it('verlangt einen Lauf ohne Sicherung und bei einer, die älter ist als der letzte Termin', () => {
		const now = at('2026-12-19T10:00:00Z'); // der letzte Termin war heute um 04:00 Uhr
		expect(catchUpNeeded(null, now)).toBe(true);
		expect(catchUpNeeded('2026-12-18', now)).toBe(true);
		expect(catchUpNeeded('2026-12-19', now)).toBe(false);
	});

	it('verlangt vor dem heutigen Termin nichts, wenn die von gestern da ist', () => {
		const now = at('2026-12-19T02:00:00Z'); // 03:00 Uhr in Berlin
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
		const run = vi.fn<(now: Date) => Promise<string>>(options.run ?? (async () => '/backup/tag'));
		const schedule = startBackupSchedule({
			run,
			newestBackup: async () => options.newest ?? null,
			log
		});
		return { run, schedule };
	}

	it('holt beim Start einen verpassten Lauf nach', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		const { run, schedule } = start({ newest: '2026-12-17' });
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(run).toHaveBeenCalledWith(at('2026-12-19T10:00:00Z'));
		schedule.stop();
	});

	it('holt nichts nach, wenn die letzte Sicherung neu genug ist, und läuft dann um 04:00 Uhr', async () => {
		vi.setSystemTime(at('2026-12-19T02:00:00Z')); // 03:00 Uhr in Berlin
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

	it('läuft danach jeden Tag genau einmal, auch über die Zeitumstellung', async () => {
		vi.setSystemTime(at('2026-03-27T10:00:00Z'));
		const { run, schedule } = start({ newest: '2026-03-27' });
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(4 * 24 * HOUR);
		const times = run.mock.calls.map(([when]) => when.toISOString().slice(0, 13));
		expect(times).toEqual(['2026-03-28T03', '2026-03-29T02', '2026-03-30T02', '2026-03-31T02']);
		schedule.stop();
	});

	it('führt denselben Termin nicht zweimal aus, wenn der Timer ein paar Millisekunden zu früh auslöst', async () => {
		vi.setSystemTime(at('2026-12-19T02:00:00Z'));
		const clock = Date.now.bind(Date);
		let early = 0;
		vi.spyOn(Date, 'now').mockImplementation(() => clock() - early);
		const { run, schedule } = start({ newest: '2026-12-18' });
		await vi.advanceTimersByTimeAsync(0);
		early = 3; // Date.now() liegt, wenn der Timer auslöst, 3 ms hinter dessen Uhr
		await vi.advanceTimersByTimeAsync(HOUR + 2000);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(60 * 1000);
		expect(run).toHaveBeenCalledTimes(1);
		schedule.stop();
	});

	it('protokolliert einen Fehlschlag mit dem Namen des Fehlers und versucht es nach einer Stunde noch einmal', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		let attempt = 0;
		const { run, schedule } = start({
			newest: '2026-12-17',
			run: async () => {
				attempt += 1;
				if (attempt === 1) throw Object.assign(new Error('Pfad /geheim/Notiz Zuhause'), { code: 'ENOSPC' });
				return '/backup/tag';
			}
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(log.error).toHaveBeenCalledTimes(1);
		const line = String(log.error.mock.calls[0][0]);
		expect(line).toContain('Error');
		expect(line).toContain('ENOSPC');
		// Keine Meldung des Fehlers: Darin könnten Pfade, Namen oder Notizen stehen.
		expect(line).not.toContain('geheim');
		expect(line).not.toContain('Notiz');

		await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS - 5000);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(run).toHaveBeenCalledTimes(2);
		// Danach geht es wieder um 04:00 Uhr weiter, nicht stündlich.
		await vi.advanceTimersByTimeAsync(5 * HOUR);
		expect(run).toHaveBeenCalledTimes(2);
		schedule.stop();
	});

	it('versucht es stündlich weiter, bis es klappt, nie später als der nächste Termin', async () => {
		vi.setSystemTime(at('2026-12-19T01:30:00Z'));
		let failing = true;
		const { run, schedule } = start({
			newest: '2026-12-17',
			run: async () => {
				if (failing) throw new RangeError('x');
				return '/backup/tag';
			}
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		expect(String(log.error.mock.calls[0][0])).toContain('RangeError');
		await vi.advanceTimersByTimeAsync(HOUR + 1000); // 02:30 UTC
		expect(run).toHaveBeenCalledTimes(2);
		// Der Termin um 03:00 UTC kommt vor der dritten Wiederholung um 03:30 UTC.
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

	it('startet keinen zweiten Lauf, solange einer läuft', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		let finish!: () => void;
		const { run, schedule } = start({
			newest: '2026-12-17',
			run: () => new Promise((resolve) => (finish = () => resolve('/backup/tag')))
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

	it('hört mit stop() auf, auch mitten im Warten', async () => {
		vi.setSystemTime(at('2026-12-19T10:00:00Z'));
		const { run, schedule } = start({ newest: '2026-12-19' });
		await vi.advanceTimersByTimeAsync(0);
		schedule.stop();
		await vi.advanceTimersByTimeAsync(3 * 24 * HOUR);
		expect(run).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('hält einen Prozess, der sich beendet, nicht am Leben', async () => {
		vi.useRealTimers();
		const set = vi.spyOn(globalThis, 'setTimeout');
		const schedule = startBackupSchedule({
			run: async () => '/backup/tag',
			newestBackup: async () => new Date().toISOString().slice(0, 10),
			log
		});
		await new Promise((resolve) => setImmediate(resolve));
		// Gewartet wird auf den nächsten Termin, Stunden entfernt.
		const waiting = set.mock.calls
			.map(([, delay], index) => ({ delay: delay ?? 0, timer: set.mock.results[index].value as NodeJS.Timeout }))
			.filter(({ delay }) => delay > 30 * 60 * 1000);
		expect(waiting.length).toBeGreaterThan(0);
		for (const { timer } of waiting) expect(timer.hasRef()).toBe(false);
		schedule.stop();
		set.mockRestore();
	});
});
