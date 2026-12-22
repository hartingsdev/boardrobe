import { basename } from 'node:path';
import { todayInBerlin } from '#lib/shared/dates.js';
import { cleanUpLinks } from '#lib/server/auth/links.js';
import { checkBackupDir, errorName, listBackups, runBackup, type BackupConfig } from '#lib/server/backup.js';
import type { Database } from '#lib/server/db.js';

/** The backup runs at this hour in Berlin. */
const DUE_HOUR = 4;
/** After a failure, a new attempt is made after this long, at the latest at the next due time. */
export const RETRY_AFTER_MS = 60 * 60 * 1000;
/** Timers sometimes fire a few milliseconds early. The extra time keeps the same due time from coming up twice. */
const SLACK_MS = 1000;

const clock = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Europe/Berlin',
	hourCycle: 'h23',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit'
});

/** Date and time in Berlin at this moment, as if it were UTC (in milliseconds). */
function berlinWallClock(ms: number): number {
	const part = (type: string) => Number(clock.formatToParts(new Date(ms)).find((p) => p.type === type)!.value);
	return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
}

/** The moment at which the clock in Berlin shows `DUE_HOUR` o'clock on the calendar day `day` (UTC midnight). */
function dueOn(day: Date): Date {
	const wall = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), DUE_HOUR);
	// The difference to UTC depends on the moment (daylight saving time). Two rounds of approximation are enough, because 04:00 never falls into a clock change.
	const guess = wall - (berlinWallClock(wall) - wall);
	return new Date(wall - (berlinWallClock(guess) - guess));
}

/** UTC midnight of today's calendar day in Berlin, shifted by `offset` days. */
function berlinDay(now: Date, offset = 0): Date {
	const [year, month, day] = todayInBerlin(now).split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day + offset));
}

/** The last due time at 04:00 in Berlin that is not after `now`. */
export function lastDue(now: Date): Date {
	const today = dueOn(berlinDay(now));
	return today <= now ? today : dueOn(berlinDay(now, -1));
}

/** The first due time at 04:00 in Berlin after `now`. */
export function nextDue(now: Date): Date {
	const today = dueOn(berlinDay(now));
	return today > now ? today : dueOn(berlinDay(now, 1));
}

/** Whether a run has to be caught up on at start-up: the newest backup (`YYYY-MM-DD`) is older than the last due time. */
export function catchUpNeeded(newest: string | null, now: Date): boolean {
	return newest === null || newest < todayInBerlin(lastDue(now));
}

export interface BackupSchedule {
	stop(): void;
}

interface Options {
	run(now: Date): Promise<string>;
	/** The day of the newest backup (`YYYY-MM-DD`), `null` without one. */
	newestBackup(): Promise<string | null>;
	log: { info(line: string): void; error(line: string): void };
}

/**
 * Runs `run` daily at 04:00 in Berlin and catches up on a missed run at start-up. After a failure it
 * continues an hour later. There is never more than one run at a time, because the next one is planned
 * only after the previous one has ended. The timer does not keep a process alive that is shutting down.
 */
export function startBackupSchedule({ run, newestBackup, log }: Options): BackupSchedule {
	let timer: NodeJS.Timeout | undefined;
	let stopped = false;

	function arm(failed: boolean): void {
		if (stopped) return;
		const now = Date.now();
		const untilDue = nextDue(new Date(now)).getTime() + SLACK_MS - now;
		timer = setTimeout(() => void attempt(), failed ? Math.min(RETRY_AFTER_MS, untilDue) : untilDue);
		timer.unref();
	}

	async function attempt(): Promise<void> {
		if (stopped) return;
		let failed = false;
		try {
			log.info(`Backup ${basename(await run(new Date()))} is finished.`);
		} catch (error) {
			failed = true;
			log.error(`Backup failed: ${errorName(error)}. Next attempt within an hour.`);
		}
		// Only now does it go on: the next run is planned after the end of this one, never during it.
		arm(failed);
	}

	void (async () => {
		const newest = await newestBackup().catch(() => null);
		if (stopped) return;
		if (catchUpNeeded(newest, new Date())) {
			log.info('The last backup is older than the last due time at 04:00. Catching up now.');
			await attempt();
		} else {
			arm(false);
		}
	})().catch((error) => log.error(`Backup: the schedule failed: ${errorName(error)}.`));

	return {
		stop() {
			stopped = true;
			clearTimeout(timer);
		}
	};
}

let current: BackupSchedule | undefined;

/**
 * Starts the daily backup when the server starts. If `BACKUP_DIR` lies inside the pictures, this is
 * reported and nothing is backed up; the app keeps running. A folder that cannot be written to is
 * reported as well; every run there fails and is repeated, in case that changes.
 *
 * Expired links to a shelf are deleted before each run, so that they are not in the backup either.
 */
export function startBackups({ db, config }: { db: Database; config: BackupConfig }): BackupSchedule {
	current?.stop();
	let schedule: BackupSchedule | undefined;
	let stopped = false;
	const stop = () => {
		stopped = true;
		schedule?.stop();
	};
	process.once('sveltekit:shutdown', stop);

	void checkBackupDir(config)
		.then((problem) => {
			if (problem === 'inside-images') {
				console.error(
					'Backup: BACKUP_DIR lies in DATA_DIR/images and would back up the pictures into themselves. There are no backups until BACKUP_DIR is changed and the app is restarted.'
				);
				return;
			}
			if (problem === 'not-writable') {
				console.error(
					'Backup: BACKUP_DIR cannot be written to. The backup is attempted anyway and repeated every hour; check the folder and its permissions.'
				);
			}
			if (stopped) return;
			schedule = startBackupSchedule({
				run: (now) => {
					cleanUpLinks(db, now);
					return runBackup(db, config, now, { log: console });
				},
				newestBackup: async () => (await listBackups(config.backupDir))[0] ?? null,
				log: console
			});
		})
		// The app keeps running even without a backup.
		.catch((error) => console.error(`Backup: the start failed: ${errorName(error)}.`));

	current = { stop };
	return current;
}
