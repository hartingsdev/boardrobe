import { basename } from 'node:path';
import { todayInBerlin } from '#lib/games/dates.js';
import { checkBackupDir, listBackups, runBackup, type BackupConfig } from '#lib/server/backup.js';
import type { Database } from '#lib/server/db.js';

/** Um diese Uhrzeit in Berlin läuft die Sicherung. */
const DUE_HOUR = 4;
/** Nach einem Fehlschlag wird nach so langer Zeit neu versucht, spätestens zum nächsten Termin. */
export const RETRY_AFTER_MS = 60 * 60 * 1000;
/** Timer lösen mitunter ein paar Millisekunden zu früh aus. Die Zugabe verhindert, dass derselbe Termin zweimal drankommt. */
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

/** Das Datum und die Uhrzeit in Berlin zu diesem Zeitpunkt, als wäre es UTC (in Millisekunden). */
function berlinWallClock(ms: number): number {
	const part = (type: string) => Number(clock.formatToParts(new Date(ms)).find((p) => p.type === type)!.value);
	return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
}

/** Der Zeitpunkt, zu dem die Uhr in Berlin am Kalendertag `day` (UTC-Mitternacht) `DUE_HOUR` Uhr zeigt. */
function dueOn(day: Date): Date {
	const wall = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), DUE_HOUR);
	// Der Unterschied zu UTC hängt vom Zeitpunkt ab (Sommerzeit). Zweimal angenähert genügt, denn 04:00 Uhr liegt nie in einer Umstellung.
	const guess = wall - (berlinWallClock(wall) - wall);
	return new Date(wall - (berlinWallClock(guess) - guess));
}

/** Mitternacht UTC am heutigen Kalendertag in Berlin, `offset` Tage verschoben. */
function berlinDay(now: Date, offset = 0): Date {
	const [year, month, day] = todayInBerlin(now).split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day + offset));
}

/** Der letzte Termin um 04:00 Uhr in Berlin, der nicht nach `now` liegt. */
export function lastDue(now: Date): Date {
	const today = dueOn(berlinDay(now));
	return today <= now ? today : dueOn(berlinDay(now, -1));
}

/** Der erste Termin um 04:00 Uhr in Berlin nach `now`. */
export function nextDue(now: Date): Date {
	const today = dueOn(berlinDay(now));
	return today > now ? today : dueOn(berlinDay(now, 1));
}

/** Ob beim Start ein Lauf nachzuholen ist: Die neueste Sicherung (`JJJJ-MM-TT`) ist älter als der letzte Termin. */
export function catchUpNeeded(newest: string | null, now: Date): boolean {
	return newest === null || newest < todayInBerlin(lastDue(now));
}

/** Name und, falls vorhanden, Code eines Fehlers. Nie die Meldung: Darin können Pfade, Namen oder Notizen stehen. */
function errorName(error: unknown): string {
	const name = error instanceof Error ? error.name : 'Unbekannt';
	const code = (error as NodeJS.ErrnoException)?.code;
	return code ? `${name} ${code}` : name;
}

export interface BackupSchedule {
	stop(): void;
}

interface Options {
	run(now: Date): Promise<string>;
	/** Der Tag der neuesten Sicherung (`JJJJ-MM-TT`), `null` ohne eine. */
	newestBackup(): Promise<string | null>;
	log: { info(line: string): void; error(line: string): void };
}

/**
 * Führt `run` täglich um 04:00 Uhr in Berlin aus und holt beim Start einen verpassten Lauf nach.
 * Nach einem Fehlschlag geht es nach einer Stunde weiter. Es läuft nie mehr als ein Lauf zugleich,
 * weil der nächste erst nach dem Ende des vorigen geplant wird. Der Timer hält einen Prozess, der
 * sich beendet, nicht am Leben.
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
			log.info(`Sicherung ${basename(await run(new Date()))} ist fertig.`);
		} catch (error) {
			failed = true;
			log.error(`Sicherung fehlgeschlagen: ${errorName(error)}. Neuer Versuch in höchstens einer Stunde.`);
		}
		// Erst jetzt geht es weiter: Der nächste Lauf wird nach dem Ende dieses geplant, nie währenddessen.
		arm(failed);
	}

	void (async () => {
		const newest = await newestBackup().catch(() => null);
		if (stopped) return;
		if (catchUpNeeded(newest, new Date())) {
			log.info('Die letzte Sicherung ist älter als der letzte Termin um 04:00 Uhr; sie wird jetzt nachgeholt.');
			await attempt();
		} else {
			arm(false);
		}
	})().catch((error) => log.error(`Sicherung: Der Zeitplan ist gescheitert: ${errorName(error)}.`));

	return {
		stop() {
			stopped = true;
			clearTimeout(timer);
		}
	};
}

let current: BackupSchedule | undefined;

/**
 * Startet beim Serverstart die tägliche Sicherung. Liegt `BACKUP_DIR` in den Bildern, wird es
 * gemeldet und nicht gesichert; die App läuft weiter. Ein Ordner, in den sich nichts schreiben
 * lässt, wird ebenfalls gemeldet; dort schlägt jeder Lauf fehl und wird wiederholt, falls sich das
 * ändert.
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
					'Sicherung: BACKUP_DIR liegt in DATA_DIR/images und würde die Bilder in sich selbst sichern. Es gibt keine Sicherungen, bis BACKUP_DIR geändert und die App neu gestartet ist.'
				);
				return;
			}
			if (problem === 'not-writable') {
				console.error(
					'Sicherung: In BACKUP_DIR lässt sich nichts schreiben. Die Sicherung wird trotzdem versucht und stündlich wiederholt; prüfe den Ordner und seine Rechte.'
				);
			}
			if (stopped) return;
			schedule = startBackupSchedule({
				run: (now) => runBackup(db, config, now),
				newestBackup: async () => (await listBackups(config.backupDir))[0] ?? null,
				log: console
			});
		})
		// Die App läuft auch ohne Sicherung weiter.
		.catch((error) => console.error(`Sicherung: Der Start ist gescheitert: ${errorName(error)}.`));

	current = { stop };
	return current;
}
