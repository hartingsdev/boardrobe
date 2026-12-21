// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import type { Game } from '#lib/shared/types.js';

export type Rating = 'best' | 'poor';

/**
 * The recommendation for exactly this number of players: `best` if the game works best with it, `poor`
 * if it is not great with it, otherwise no statement (`null`). The lists of the domain logic never
 * overlap; if they did, `best` would win.
 */
export function rating(game: Pick<Game, 'bestPlayers' | 'poorPlayers'>, players: number): Rating | null {
	if (game.bestPlayers.includes(players)) return 'best';
	return game.poorPlayers.includes(players) ? 'poor' : null;
}
