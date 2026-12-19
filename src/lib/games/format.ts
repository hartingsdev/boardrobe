// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import { rating } from '#lib/games/rating.js';
import type { Game } from '#lib/games/types.js';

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

/** Personen und Dauer in einer Zeile, für die Sammlung: „2–4 Pers., 45 min“. */
export function shortFacts(game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes'>): string {
	const players = range(game.minPlayers, game.maxPlayers);
	const minutes = range(game.minMinutes, game.maxMinutes);
	if (players === null && minutes === null) return `Personen und Dauer ${UNKNOWN}`;
	const whole = (part: string) => part.replaceAll(' ', '\u00a0');
	// Umbrechen soll die Zeile nur zwischen den beiden Angaben. „Personen unbekannt“ ist dafür bei 320 px zu breit
	// und bräche sonst mitten im Wort.
	return [
		players === null ? `Personen ${UNKNOWN}` : whole(`${players} Pers.`),
		whole(minutes === null ? `Dauer ${UNKNOWN}` : `${minutes} min`)
	].join(', ');
}

const GROUP = ['', 'Allein', 'Zu zweit', 'Zu dritt', 'Zu viert', 'Zu fünft', 'Zu sechst', 'Zu siebt'];

/** „Zu fünft am besten“ oder „Zu fünft eher nicht“; leer, wenn die Empfehlung nichts hervorhebt. */
export function ratingText(game: Pick<Game, 'bestPlayers' | 'poorPlayers'>, players: number): string {
	const group = GROUP[players];
	const result = rating(game, players);
	if (!group || result === null) return '';
	return `${group} ${result === 'best' ? 'am besten' : 'eher nicht'}`;
}

const or = new Intl.ListFormat('de', { type: 'disjunction' });

/** „am besten 3 oder 4, eher nicht 2“; leer, wenn nichts bekannt ist. */
export function recommendationText({ bestPlayers, poorPlayers }: Pick<Game, 'bestPlayers' | 'poorPlayers'>): string {
	return [
		bestPlayers.length > 0 && `am besten ${or.format(bestPlayers.map(String))}`,
		poorPlayers.length > 0 && `eher nicht ${or.format(poorPlayers.map(String))}`
	]
		.filter(Boolean)
		.join(', ');
}

/**
 * Die Zeile „Personen“ in den Details: die Spielerzahl der Schachtel und die Empfehlung. „unbekannt“ steht nur,
 * wenn beides fehlt; bei bekannter Empfehlung ohne Spielerzahl wäre es neben ihr irreführend.
 */
export function peopleText(
	game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers'>
): string {
	return [range(game.minPlayers, game.maxPlayers), recommendationText(game)].filter(Boolean).join(', ') || UNKNOWN;
}

const day = new Intl.DateTimeFormat('de', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

/** Ein Kalendertag `JJJJ-MM-TT` als „1. Dez. 2026“. */
export const dayText = (date: string): string => day.format(new Date(`${date}T00:00:00Z`));
