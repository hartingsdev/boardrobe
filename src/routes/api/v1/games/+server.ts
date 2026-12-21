import type { GameInput } from '#lib/shared/types.js';
import { api, methodNotAllowed } from '#lib/server/api.js';
import { createGame, publicGame, searchGames, type GameQuery } from '#lib/server/domain/games.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api(
	{
		query: {
			text: 'text',
			locationId: 'int',
			players: 'int',
			maxMinutes: 'int',
			complexity: 'text',
			category: 'text',
			tag: 'text',
			archived: 'bool'
		}
	},
	({ db, owner, filters }) => ({ games: searchGames(db, owner, filters as GameQuery).map(publicGame) })
);

export const POST: RequestHandler = api(
	{ write: true, body: 'required', status: 201 },
	({ db, owner, body }) => publicGame(createGame(db, owner, body as GameInput))
);

export const fallback = methodNotAllowed('GET', 'POST');
