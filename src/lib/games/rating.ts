// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import type { Game } from '#lib/games/types.js';

export type Rating = 'best' | 'poor';

/**
 * Die Empfehlung für genau diese Personenzahl: `best`, wenn das Spiel mit ihr am besten funktioniert,
 * `poor`, wenn eher nicht, sonst keine Aussage (`null`). Die Listen der Fachlogik überschneiden
 * sich nie; wäre es doch so, gälte `best`.
 */
export function rating(game: Pick<Game, 'bestPlayers' | 'poorPlayers'>, players: number): Rating | null {
	if (game.bestPlayers.includes(players)) return 'best';
	return game.poorPlayers.includes(players) ? 'poor' : null;
}
