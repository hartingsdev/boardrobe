// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import { filterQuery, parseFilter } from '#lib/games/filter.js';

/** Eine Adresse, auch die nur lesbare aus `$app/state`. */
interface Address {
	searchParams: Pick<URLSearchParams, 'get'>;
}

/** So viele Partien kommen je Schritt dazu. */
export const PLAYS_STEP = 100;

const month = new Intl.DateTimeFormat('de', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const day = new Intl.DateTimeFormat('de', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** Ein Kalendertag als „14. Dez.“, für Listen, in denen das Jahr darüber steht. */
export const shortDay = (date: string): string => day.format(utc(date));

/** Gliedert Partien, neueste zuerst, nach Monat („Dezember 2026“). */
export function byMonth<T extends { playedOn: string }>(plays: T[]): { title: string; plays: T[] }[] {
	const months: { title: string; plays: T[] }[] = [];
	for (const play of plays) {
		const title = month.format(utc(play.playedOn));
		if (months.at(-1)?.title !== title) months.push({ title, plays: [] });
		months.at(-1)!.plays.push(play);
	}
	return months;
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
