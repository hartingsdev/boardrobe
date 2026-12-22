import { todayInBerlin } from '#lib/shared/dates.js';
import { monthOf, shownPlays } from '#lib/games/diary.js';
import { listedPlay } from '#lib/games/format.js';
import { posterOf } from '#lib/shared/poster-source.js';
import { searchGames } from '#lib/server/domain/games.js';
import { countPlays, newestPlays, playDays } from '#lib/server/domain/plays.js';
import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	const { db, owner } = session(locals);
	const shelf = searchGames(db, owner, {});
	const plays = newestPlays(db, owner, shownPlays(url));
	// The list can stop in the middle of the oldest month. Its calendar still shows the whole month.
	const oldest = plays.at(-1);
	const days = oldest ? playDays(db, owner, `${monthOf(oldest.playedOn)}-01`) : [];
	const used = new Set([...plays.map(({ game }) => game.id), ...days.map(({ gameId }) => gameId)]);
	const games = [...shelf, ...searchGames(db, owner, { archived: true })].filter(({ id }) => used.has(id));
	return {
		plays: plays.map((play) => listedPlay(locals.texts, play)),
		days,
		/** The pictures of the games, including archived ones, by number. */
		posters: Object.fromEntries(games.map((game) => [game.id, posterOf(game)])),
		total: countPlays(db, owner, {}),
		hasGames: shelf.length > 0,
		today: todayInBerlin(new Date())
	};
};
