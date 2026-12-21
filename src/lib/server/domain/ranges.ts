import type { Game } from '#lib/shared/types.js';
import { DomainError } from '#lib/server/domain/errors.js';

/** The upper limit of a range must not be below the lower one; for games and expansions. */
export function checkRanges(game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes'>): void {
	const { minPlayers, maxPlayers, minMinutes, maxMinutes } = game;
	if (minPlayers !== null && maxPlayers !== null && maxPlayers < minPlayers) {
		throw new DomainError(
			'invalid',
			`The maximum number of players (${maxPlayers}) can’t be below the minimum (${minPlayers}).`,
			'maxPlayers'
		);
	}
	if (minMinutes !== null && maxMinutes !== null && maxMinutes < minMinutes) {
		throw new DomainError(
			'invalid',
			`The longest playing time (${maxMinutes} min) can’t be below the shortest (${minMinutes} min).`,
			'maxMinutes'
		);
	}
}
