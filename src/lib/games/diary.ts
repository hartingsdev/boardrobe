// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { filterQuery, parseFilter } from '#lib/games/filter.js';

/** An address, including the read-only one from `$app/state`. */
interface Address {
	searchParams: Pick<URLSearchParams, 'get'>;
}

/** This many plays are added per step. */
export const PLAYS_STEP = 100;

const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** Weekdays from Monday. Not from `Intl`: Node and browsers may abbreviate differently. */
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Which day of the week from Monday, counting from 0. */
const weekday = (date: string) => (utc(date).getUTCDay() + 6) % 7;

/** A calendar day as “Mon, 14 December”, for lists in which the year is shown above. */
export const longDay = (date: string): string => `${WEEKDAYS[weekday(date)]}, ${day.format(utc(date))}`;

/** The month `YYYY-MM` of a calendar day. */
export const monthOf = (date: string): string => date.slice(0, 7);

/** Plays of a month: `month` as `YYYY-MM`, `title` as “December 2026”. */
export interface DiaryMonth<T> {
	month: string;
	title: string;
	plays: T[];
}

/** Groups plays, newest first, by month. */
export function byMonth<T extends { playedOn: string }>(plays: T[]): DiaryMonth<T>[] {
	const months: DiaryMonth<T>[] = [];
	for (const play of plays) {
		const key = monthOf(play.playedOn);
		if (months.at(-1)?.month !== key) months.push({ month: key, title: month.format(utc(play.playedOn)), plays: [] });
		months.at(-1)!.plays.push(play);
	}
	return months;
}

/** A month `YYYY-MM` as a calendar from Monday: empty places before the first and all days. */
export function monthGrid(month: string): { blanks: number; days: string[] } {
	const [year, number] = month.split('-').map(Number);
	const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
	return {
		blanks: weekday(`${month}-01`),
		days: Array.from({ length }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`)
	};
}

/** How many plays the diary shows, from `count` in the address. */
export function shownPlays(url: Address): number {
	const text = url.searchParams.get('count') ?? '';
	const count = /^[1-9]\d{0,6}$/.test(text) ? Number(text) : PLAYS_STEP;
	return count % PLAYS_STEP === 0 ? count : PLAYS_STEP;
}

export const diaryHref = (shown: number): string =>
	shown === PLAYS_STEP ? '/diary' : `/diary?count=${shown}`;

/**
 * Where to go back to from the form of a play: to the details of the game you came from (`game` along
 * with filters in the address), otherwise to the diary. Only checked values are taken from the address.
 */
export function backTo(url: Address): string {
	const game = url.searchParams.get('game') ?? '';
	return /^[1-9]\d*$/.test(game)
		? `/games/${game}${filterQuery(parseFilter(url.searchParams))}`
		: diaryHref(shownPlays(url));
}
