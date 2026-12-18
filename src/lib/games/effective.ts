// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import type { Votes } from '#lib/games/rating.js';
import type { Complexity, Estimable, Game } from '#lib/games/types.js';

/** Unveränderte Werte von BoardGameGeek zu einem Spiel. */
export interface BggValues {
	minPlayers: number | null;
	maxPlayers: number | null;
	minMinutes: number | null;
	maxMinutes: number | null;
	averageWeight: number | null;
	votes: Votes;
}

/** Woher ein Wert kommt: eigene Angabe, BGG, Schätzung der KI; `null`, wenn es keinen Wert gibt. */
export type Source = 'own' | 'bgg' | 'estimate' | null;

export interface Effective {
	minPlayers: number | null;
	maxPlayers: number | null;
	minMinutes: number | null;
	maxMinutes: number | null;
	complexity: Complexity | null;
	source: Record<Estimable, Source>;
}

/** BGG-Gewicht unter 2,0 ist leicht, unter 3,0 mittel, sonst schwer. */
function complexityFromWeight(weight: number): Complexity {
	return weight < 2 ? 'leicht' : weight < 3 ? 'mittel' : 'schwer';
}

/**
 * Wählt den Wert in der Reihenfolge eigene Angabe, BGG, Schätzung. Eine Angabe ist geschätzt, wenn
 * ihr Feld in `game.estimated` steht, sonst ist sie eigen.
 */
function pick<T>(
	own: T | null,
	estimated: boolean,
	bgg: T | null
): { value: T | null; source: Source } {
	if (own !== null && !estimated) return { value: own, source: 'own' };
	if (bgg !== null) return { value: bgg, source: 'bgg' };
	if (own !== null) return { value: own, source: 'estimate' };
	return { value: null, source: null };
}

/**
 * Die Angaben, mit denen Regal und Filter rechnen: eigene Angaben vor BGG, BGG vor Schätzungen.
 * Schlagwörter kommen nie von BGG; hier gibt es dafür nur die Quelle.
 */
export function effective(game: Game, bgg: BggValues | null): Effective {
	const estimated = (field: Estimable) => game.estimated.includes(field);
	const minPlayers = pick(game.minPlayers, estimated('minPlayers'), bgg?.minPlayers ?? null);
	const maxPlayers = pick(game.maxPlayers, estimated('maxPlayers'), bgg?.maxPlayers ?? null);
	const minMinutes = pick(game.minMinutes, estimated('minMinutes'), bgg?.minMinutes ?? null);
	const maxMinutes = pick(game.maxMinutes, estimated('maxMinutes'), bgg?.maxMinutes ?? null);
	const weight = bgg?.averageWeight ?? null;
	const complexity = pick(
		game.complexity,
		estimated('complexity'),
		weight === null ? null : complexityFromWeight(weight)
	);
	const tags: Source = game.tags.length === 0 ? null : estimated('tags') ? 'estimate' : 'own';
	return {
		minPlayers: minPlayers.value,
		maxPlayers: maxPlayers.value,
		minMinutes: minMinutes.value,
		maxMinutes: maxMinutes.value,
		complexity: complexity.value,
		source: {
			minPlayers: minPlayers.source,
			maxPlayers: maxPlayers.source,
			minMinutes: minMinutes.source,
			maxMinutes: maxMinutes.source,
			complexity: complexity.source,
			tags
		}
	};
}
