import type { Game } from '#lib/shared/types.js';
import { problem } from '#lib/texts/problem.js';
import { checkAll, DomainError } from '#lib/server/domain/errors.js';

/** The upper limit of a range must not be below the lower one; for games and expansions. */
export function checkRanges(game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes'>): void {
	const { minPlayers, maxPlayers, minMinutes, maxMinutes } = game;
	checkAll(
		() => {
			if (minPlayers !== null && maxPlayers !== null && maxPlayers < minPlayers) {
				throw new DomainError(
					'invalid',
					problem('playersBelowMinimum', { min: minPlayers, max: maxPlayers }),
					'maxPlayers'
				);
			}
		},
		() => {
			if (minMinutes !== null && maxMinutes !== null && maxMinutes < minMinutes) {
				throw new DomainError(
					'invalid',
					problem('minutesBelowMinimum', { min: minMinutes, max: maxMinutes }),
					'maxMinutes'
				);
			}
		}
	);
}
