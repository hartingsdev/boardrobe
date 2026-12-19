// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import type { Source } from '#lib/games/effective.js';
import { bestWith, rating, type Votes } from '#lib/games/rating.js';

export const UNKNOWN = 'unbekannt';

function range(min: number | null, max: number | null): string | null {
	if (min === null && max === null) return null;
	if (max === null) return `ab ${min}`;
	if (min === null) return `bis ${max}`;
	return min === max ? String(min) : `${min}–${max}`;
}

export const playersText = (min: number | null, max: number | null): string =>
	range(min, max) ?? UNKNOWN;

export function minutesText(min: number | null, max: number | null): string {
	const text = range(min, max);
	return text === null ? UNKNOWN : `${text} min`;
}

const GROUP = ['', 'Allein', 'Zu zweit', 'Zu dritt', 'Zu viert', 'Zu fünft', 'Zu sechst', 'Zu siebt'];

/** „Zu fünft am besten“ oder „Zu fünft eher nicht“; leer, wenn die Empfehlung nichts hervorhebt. */
export function ratingText(votes: Votes | null, players: number): string {
	const group = GROUP[players];
	const result = rating(votes, players);
	if (!group || result === null || result === 'recommended') return '';
	return `${group} ${result === 'best' ? 'am besten' : 'eher nicht'}`;
}

/** „am besten 3 oder 4“; leer, wenn nichts bekannt ist. */
export function bestText(votes: Votes | null): string {
	const best = bestWith(votes);
	if (best.length === 0) return '';
	return `am besten ${new Intl.ListFormat('de', { type: 'disjunction' }).format(best.map(String))}`;
}

/** Herkunft der Werte, die nicht vom Menschen stammen. */
export function originText(sources: Source[]): string {
	const parts = [];
	if (sources.includes('bgg')) parts.push('von BoardGameGeek');
	if (sources.includes('estimate')) parts.push('geschätzt');
	return parts.join(', ');
}

const day = new Intl.DateTimeFormat('de', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

/** Ein Kalendertag `JJJJ-MM-TT` als „1. Dez. 2026“. */
export const dayText = (date: string): string => day.format(new Date(`${date}T00:00:00Z`));
