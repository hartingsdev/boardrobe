import { shownPlays } from '#lib/games/diary.js';
import { boxColor } from '#lib/games/motifs.js';
import { searchGames } from '#lib/server/domain/games.js';
import { countPlays, newestPlays } from '#lib/server/domain/plays.js';
import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	const { db, accountId } = session(locals);
	const shelf = searchGames(db, accountId, {});
	const archived = searchGames(db, accountId, { archived: true });
	const colors = new Map([...shelf, ...archived].map((game) => [game.id, boxColor(game)]));
	return {
		plays: newestPlays(db, accountId, shownPlays(url)).map((play) => ({
			...play,
			color: colors.get(play.game.id) ?? 1
		})),
		total: countPlays(db, accountId, {}),
		hasGames: shelf.length > 0
	};
};
