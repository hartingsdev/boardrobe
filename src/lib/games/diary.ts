// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import { filterQuery, parseFilter } from '#lib/games/filter.js';

/** Eine Adresse, auch die nur lesbare aus `$app/state`. */
interface Address {
	searchParams: Pick<URLSearchParams, 'get'>;
}

/** So viele Partien kommen je Schritt dazu. */
export const PLAYS_STEP = 100;

const month = new Intl.DateTimeFormat('de', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const day = new Intl.DateTimeFormat('de', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** Wochentage ab Montag. Nicht von `Intl`: Node und Browser kürzen verschieden ab („Mo.“ und „Mo“). */
export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
/** Der wievielte Tag der Woche ab Montag, von 0 an. */
const weekday = (date: string) => (utc(date).getUTCDay() + 6) % 7;

/** Ein Kalendertag als „Mo, 14. Dezember“, für Listen, in denen das Jahr darüber steht. */
export const longDay = (date: string): string => `${WEEKDAYS[weekday(date)]}, ${day.format(utc(date))}`;

/** Der Monat `JJJJ-MM` eines Kalendertags. */
export const monthOf = (date: string): string => date.slice(0, 7);

/** Partien eines Monats: `month` als `JJJJ-MM`, `title` als „Dezember 2026“. */
export interface DiaryMonth<T> {
	month: string;
	title: string;
	plays: T[];
}

/** Gliedert Partien, neueste zuerst, nach Monat. */
export function byMonth<T extends { playedOn: string }>(plays: T[]): DiaryMonth<T>[] {
	const months: DiaryMonth<T>[] = [];
	for (const play of plays) {
		const key = monthOf(play.playedOn);
		if (months.at(-1)?.month !== key) months.push({ month: key, title: month.format(utc(play.playedOn)), plays: [] });
		months.at(-1)!.plays.push(play);
	}
	return months;
}

/** Ein Monat `JJJJ-MM` als Kalender ab Montag: leere Plätze vor dem Ersten und alle Tage. */
export function monthGrid(month: string): { blanks: number; days: string[] } {
	const [year, number] = month.split('-').map(Number);
	const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
	return {
		blanks: weekday(`${month}-01`),
		days: Array.from({ length }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`)
	};
}

/** Wie viele Partien das Tagebuch zeigt, aus `anzahl` in der Adresse. */
export function shownPlays(url: Address): number {
	const text = url.searchParams.get('anzahl') ?? '';
	const count = /^[1-9]\d{0,6}$/.test(text) ? Number(text) : PLAYS_STEP;
	return count % PLAYS_STEP === 0 ? count : PLAYS_STEP;
}

export const diaryHref = (shown: number): string =>
	shown === PLAYS_STEP ? '/tagebuch' : `/tagebuch?anzahl=${shown}`;

/**
 * Wohin es vom Formular einer Partie zurückgeht: zu den Details des Spiels, von denen man kam (`spiel`
 * samt Filtern in der Adresse), sonst ins Tagebuch. Aus der Adresse kommen nur geprüfte Werte.
 */
export function backTo(url: Address): string {
	const game = url.searchParams.get('spiel') ?? '';
	return /^[1-9]\d*$/.test(game)
		? `/spiele/${game}${filterQuery(parseFilter(url.searchParams))}`
		: diaryHref(shownPlays(url));
}
