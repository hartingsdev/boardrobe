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

/**
 * BGG-Gewicht unter 2,0 ist leicht, unter 3,0 mittel, sonst schwer. Ein Gewicht von 0 heißt auf BGG
 * „noch nicht bewertet“ und gilt als unbekannt.
 */
function complexityFromWeight(weight: number | null): Complexity | null {
	if (weight === null || !(weight > 0)) return null;
	return weight < 2 ? 'leicht' : weight < 3 ? 'mittel' : 'schwer';
}

interface Picked<T> {
	value: T | null;
	source: Source;
}

/** Ein Wert mit seiner Quelle; `Source` ohne `null`. */
interface Candidate<T> {
	value: T;
	source: 'own' | 'bgg' | 'estimate';
}

/**
 * Die Werte in der Reihenfolge eigene Angabe, BGG, Schätzung. Eine Angabe ist geschätzt, wenn ihr
 * Feld in `game.estimated` steht, sonst ist sie eigen.
 */
function candidates<T>(own: T | null, estimated: boolean, bgg: T | null): Candidate<T>[] {
	const list: Candidate<T>[] = [];
	if (own !== null && !estimated) list.push({ value: own, source: 'own' });
	if (bgg !== null) list.push({ value: bgg, source: 'bgg' });
	if (own !== null && estimated) list.push({ value: own, source: 'estimate' });
	return list;
}

const NONE = { value: null, source: null } as const;

const first = <T>(list: Candidate<T>[]): Picked<T> => list[0] ?? NONE;

const PRIORITY = { own: 0, bgg: 1, estimate: 2 } as const;

/**
 * Widersprechen sich Untergrenze und Obergrenze (Untergrenze über der Obergrenze) und stammen sie
 * aus verschiedenen Quellen, entfällt die Angabe mit der niedrigeren Rangfolge, mit Wert und
 * Quelle. An ihre Stelle tritt die nächste Angabe in der Rangfolge, die nicht widerspricht; gibt es
 * keine, bleibt das Feld leer. Aus derselben Quelle bleibt beides, wie es ist.
 */
function reconcile(
	minCandidates: Candidate<number>[],
	maxCandidates: Candidate<number>[]
): [Picked<number>, Picked<number>] {
	const min = first(minCandidates);
	const max = first(maxCandidates);
	if (min.value === null || max.value === null || min.value <= max.value) return [min, max];
	if (min.source === null || max.source === null || min.source === max.source) return [min, max];
	if (PRIORITY[min.source] < PRIORITY[max.source]) {
		const lowerBound = min.value;
		return [min, maxCandidates.find((candidate) => candidate.value >= lowerBound) ?? NONE];
	}
	const upperBound = max.value;
	return [minCandidates.find((candidate) => candidate.value <= upperBound) ?? NONE, max];
}

/**
 * Die Angaben, mit denen Regal und Filter rechnen: eigene Angaben vor BGG, BGG vor Schätzungen,
 * je Feld. Widerspricht eine Untergrenze einer Obergrenze aus anderer Quelle, zählt die mit der
 * niedrigeren Rangfolge nicht, sondern die nächste, die nicht widerspricht (Spielerzahl und Dauer
 * je für sich). Schlagwörter kommen nie von BGG;
 * hier gibt es dafür nur die Quelle.
 */
export function effective(game: Game, bgg: BggValues | null): Effective {
	const estimated = (field: Estimable) => game.estimated.includes(field);
	const [minPlayers, maxPlayers] = reconcile(
		candidates(game.minPlayers, estimated('minPlayers'), bgg?.minPlayers ?? null),
		candidates(game.maxPlayers, estimated('maxPlayers'), bgg?.maxPlayers ?? null)
	);
	const [minMinutes, maxMinutes] = reconcile(
		candidates(game.minMinutes, estimated('minMinutes'), bgg?.minMinutes ?? null),
		candidates(game.maxMinutes, estimated('maxMinutes'), bgg?.maxMinutes ?? null)
	);
	const complexity = first(
		candidates(
			game.complexity,
			estimated('complexity'),
			complexityFromWeight(bgg?.averageWeight ?? null)
		)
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
