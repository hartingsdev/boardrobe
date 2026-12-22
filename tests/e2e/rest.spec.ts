import { expect, test } from '../support/test';
import {
	app,
	freshUser,
	keyFor,
	newGame,
	newLocation,
	rest,
	restOk,
	unique,
	withDb,
	type Reply
} from '../support/api';

// The accounts of this file are called rest-*; other files run in parallel on the same database.
const GAME_FIELDS = [
	'archivedAt',
	'bestPlayers',
	'bggRatedOn',
	'bggRating',
	'bggUrl',
	'categories',
	'color',
	'complexity',
	'description',
	'edition',
	'estimated',
	'expansions',
	'explainMinutes',
	'explainerIds',
	'feel',
	'hasImage',
	'id',
	'locationId',
	'locationIds',
	'maxMinutes',
	'maxPlayers',
	'minAge',
	'minMinutes',
	'minPlayers',
	'mode',
	'motif',
	'note',
	'playedBefore',
	'poorPlayers',
	'rulesUrl',
	'setupMinutes',
	'tags',
	'title',
	'weight',
	'year'
];

interface Fixture {
	a: string;
	aReadOnly: string;
	b: string;
	location: number;
	game: number;
	expansion: number;
	play: number;
}

let fx: Fixture;
let snapshot: unknown;

/** Everything account a sees, in a form for comparing. */
async function seen(token: string) {
	return {
		games: (await restOk(token, 'GET', '/games')).games,
		archived: (await restOk(token, 'GET', '/games?archived=true')).games,
		locations: (await restOk(token, 'GET', '/locations')).locations,
		players: (await restOk(token, 'GET', '/players')).players,
		plays: (await restOk(token, 'GET', '/plays')).plays
	};
}

test.beforeAll(async () => {
	const user = freshUser('rest-a');
	const a = keyFor(user);
	const location = await newLocation(a, 'Living room');
	const game = await newGame(a, location, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		minMinutes: 30,
		maxMinutes: 45,
		complexity: 'medium',
		categories: ['tile-laying'],
		tags: ['Portugal'],
		expansions: [{ name: 'Crystal Mosaic' }]
	});
	const player = await restOk(a, 'POST', '/players', { name: 'Ben' }, 201);
	const play = await restOk(
		a,
		'POST',
		'/plays',
		{ gameId: game.id, playedOn: '2026-01-15', playerIds: [player.id], outcome: 'okay', winners: [player.name], requestId: 'rest-fixture-1' },
		201
	);
	fx = {
		a,
		aReadOnly: keyFor(user, true),
		b: keyFor(freshUser('rest-b')),
		location,
		game: game.id,
		expansion: game.expansions[0].id,
		play: play.id
	};
	snapshot = await seen(a);
});

interface Row {
	name: string;
	method: string;
	path: (f: Fixture) => string;
	body?: (f: Fixture) => unknown;
	write: boolean;
	/** What account b experiences with ids of a. */
	foreign: (reply: Reply) => void;
}

const notFound = (reply: Reply) => {
	expect(reply.status).toBe(404);
	expect(reply.body.error.code).toBe('not_found');
};
const emptyList = (key: string) => (reply: Reply) => {
	expect(reply.status).toBe(200);
	expect(reply.body[key]).toEqual([]);
};

const ROWS: Row[] = [
	{ name: 'GET /games', method: 'GET', path: () => '/games', write: false, foreign: emptyList('games') },
	{ name: 'GET /games/:id', method: 'GET', path: (f) => `/games/${f.game}`, write: false, foreign: notFound },
	{
		name: 'POST /games',
		method: 'POST',
		path: () => '/games',
		body: (f) => ({ title: 'Foreign', locationId: f.location }),
		write: true,
		foreign: notFound
	},
	{
		name: 'PATCH /games/:id',
		method: 'PATCH',
		path: (f) => `/games/${f.game}`,
		body: () => ({ note: 'foreign' }),
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/:id/archive',
		method: 'POST',
		path: (f) => `/games/${f.game}/archive`,
		body: () => ({}),
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/:id/restore',
		method: 'POST',
		path: (f) => `/games/${f.game}/restore`,
		body: (f) => ({ locationId: f.location }),
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/:id/expansions',
		method: 'POST',
		path: (f) => `/games/${f.game}/expansions`,
		body: () => ({ name: 'Foreign' }),
		write: true,
		foreign: notFound
	},
	{
		name: 'PATCH /expansions/:id',
		method: 'PATCH',
		path: (f) => `/expansions/${f.expansion}`,
		body: () => ({ name: 'Foreign' }),
		write: true,
		foreign: notFound
	},
	{
		name: 'DELETE /expansions/:id',
		method: 'DELETE',
		path: (f) => `/expansions/${f.expansion}`,
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/played-before',
		method: 'POST',
		path: () => '/games/played-before',
		body: (f) => ({ ids: [f.game], value: true }),
		write: true,
		foreign: notFound
	},
	{
		// The location of a is not a location for b: the row fails, nothing is created.
		name: 'POST /games/import',
		method: 'POST',
		path: () => '/games/import',
		body: () => ({ dryRun: false, rows: [{ title: 'Foreign', location: 'Living room' }] }),
		write: true,
		foreign: (reply) => {
			expect(reply.status).toBe(200);
			expect(reply.body.rows.map((row: { status: string }) => row.status)).toEqual(['error']);
		}
	},
	{ name: 'GET /locations', method: 'GET', path: () => '/locations', write: false, foreign: emptyList('locations') },
	{
		// A location of its own in b is allowed; a does not get it (see below).
		name: 'POST /locations',
		method: 'POST',
		path: () => '/locations',
		body: () => ({ name: 'Only in b' }),
		write: true,
		foreign: (reply) => expect(reply.status).toBe(201)
	},
	{ name: 'GET /categories', method: 'GET', path: () => '/categories', write: false, foreign: (reply) => expect(JSON.stringify(reply.body)).not.toContain('tile-laying') },
	{ name: 'GET /tags', method: 'GET', path: () => '/tags', write: false, foreign: emptyList('tags') },
	{ name: 'GET /players', method: 'GET', path: () => '/players', write: false, foreign: emptyList('players') },
	{
		name: 'POST /players',
		method: 'POST',
		path: () => '/players',
		body: () => ({ name: 'Only in b' }),
		write: true,
		foreign: (reply) => expect(reply.status).toBe(201)
	},
	{
		name: 'GET /plays',
		method: 'GET',
		path: () => '/plays',
		write: false,
		foreign: (reply) => {
			emptyList('plays')(reply);
			expect(reply.body.total).toBe(0);
		}
	},
	{
		name: 'POST /plays',
		method: 'POST',
		path: () => '/plays',
		body: (f) => ({ gameId: f.game }),
		write: true,
		foreign: notFound
	},
	{
		name: 'PATCH /plays/:id',
		method: 'PATCH',
		path: (f) => `/plays/${f.play}`,
		body: () => ({ note: 'foreign', outcome: 'great', winners: [] }),
		write: true,
		foreign: notFound
	},
	{
		name: 'DELETE /plays/:id',
		method: 'DELETE',
		path: (f) => `/plays/${f.play}`,
		write: true,
		foreign: notFound
	},
	{
		name: 'GET /statistics',
		method: 'GET',
		path: () => '/statistics',
		write: false,
		foreign: (reply) => {
			expect(reply.status).toBe(200);
			for (const list of ['mostPlayed', 'longestAgo', 'neverPlayed', 'noPlayYet', 'wins']) {
				expect(reply.body[list]).toEqual([]);
			}
		}
	}
];

test.describe('access per route', () => {
	for (const row of ROWS) {
		test.describe(row.name, () => {
			test('without a token gives 401', async () => {
				const reply = await rest(null, row.method, row.path(fx), row.body?.(fx));
				expect(reply.status).toBe(401);
				expect(reply.body.error.code).toBe('unauthorized');
				expect(reply.headers.get('www-authenticate')).toBe('Bearer');
			});

			test('with the token of b the data of a cannot be seen', async () => {
				row.foreign(await rest(fx.b, row.method, row.path(fx), row.body?.(fx)));
			});

			test(row.write ? 'a read-only key gets 403' : 'a read-only key may read', async () => {
				const reply = await rest(fx.aReadOnly, row.method, row.path(fx), row.body?.(fx));
				if (row.write) {
					expect(reply.status).toBe(403);
					expect(reply.body.error.code).toBe('read_only');
				} else {
					expect(reply.status).toBe(200);
				}
			});
		});
	}

	test('after all that nothing in the data of a has changed, and b has only created its own', async () => {
		expect(await seen(fx.a)).toEqual(snapshot);
		const locations = (await restOk(fx.b, 'GET', '/locations')).locations;
		expect(locations.map((l: { name: string }) => l.name)).toEqual(['Only in b']);
	});
});

test.describe('error format', () => {
	test('400 invalid names code, English message and field', async () => {
		const reply = await rest(fx.a, 'POST', '/games', { title: '', locationId: fx.location });
		expect(reply.status).toBe(400);
		expect(reply.body).toEqual({
			error: { code: 'invalid', message: 'Enter a title.', field: 'title' }
		});
	});

	test('400 invalid also for invalid JSON and a missing body', async () => {
		const broken = await rest(fx.a, 'POST', '/games', '{"title":');
		expect(broken.status).toBe(400);
		expect(broken.body.error).toEqual({ code: 'invalid', message: 'The body isn’t valid JSON.' });
		const missing = await rest(fx.a, 'POST', '/games');
		expect(missing.status).toBe(400);
		expect(missing.body.error.code).toBe('invalid');
	});

	test('plays: how it went can be added, changed and removed, and wrong values name the field', async () => {
		const token = keyFor(freshUser('rest-outcome'));
		const game = await newGame(token, await newLocation(token, 'Home'), { title: 'Azul' });
		const { id } = await restOk(token, 'POST', '/plays', { gameId: game.id }, 201);
		const change = (body: object) => restOk(token, 'PATCH', `/plays/${id}`, body);
		expect(await change({ outcome: 'didnt_fit', outcomeReasons: ['too_long'] })).toMatchObject({ outcome: 'didnt_fit', outcomeReasons: ['too_long'] });
		expect(await change({ outcome: 'great' })).toMatchObject({ outcome: 'great', outcomeReasons: [] });
		for (const [body, field] of [
			[{ outcome: 'bad' }, 'outcome'],
			[{ outcomeReasons: ['too_long'] }, 'outcomeReasons'],
			[{ outcome: 'didnt_fit', outcomeReasons: ['boring'] }, 'outcomeReasons']
		] as const) {
			const reply = await rest(token, 'PATCH', `/plays/${id}`, body);
			expect(reply.status).toBe(400);
			expect(reply.body.error).toMatchObject({ code: 'invalid', field });
		}
		expect(await change({ outcome: null })).toMatchObject({ outcome: null, outcomeReasons: [] });
	});

	test('404 not_found, also for an id that is not one', async () => {
		for (const path of ['/games/999999', '/games/abc', '/games/0', '/games/-1']) {
			const reply = await rest(fx.a, 'GET', path);
			expect(reply.status, path).toBe(404);
			expect(reply.body).toEqual({
				error: { code: 'not_found', message: 'This game doesn’t exist.' }
			});
		}
	});

	test('409 conflict names the field', async () => {
		const reply = await rest(fx.a, 'POST', '/locations', { name: 'living room' });
		expect(reply.status).toBe(409);
		expect(reply.body.error).toMatchObject({ code: 'conflict', field: 'name' });
		expect(reply.body.error.message).toMatch(/Living room|living room/);
	});

	test('no response may be cached, and none carries CORS headers', async () => {
		for (const reply of [
			await rest(fx.a, 'GET', '/games'),
			await rest(fx.a, 'GET', '/games/999999'),
			await rest(null, 'GET', '/games')
		]) {
			expect(reply.headers.get('cache-control')).toBe('no-store');
			expect([...reply.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
		}
	});
});

test.describe('methods', () => {
	for (const path of ['/games/1', '/locations/1']) {
		test(`DELETE ${path} gives 405 in the error format`, async () => {
			// Even with a valid key and for data of a: deleting is only possible in the web interface.
			const id = path.startsWith('/games') ? fx.game : fx.location;
			const reply = await rest(fx.a, 'DELETE', path.replace('1', String(id)));
			expect(reply.status).toBe(405);
			expect(reply.body.error.code).toBe('method_not_allowed');
		});
	}

	test('DELETE /games/:id leaves the game untouched, and Allow names the allowed methods', async () => {
		const reply = await rest(fx.a, 'DELETE', `/games/${fx.game}`);
		expect(reply.headers.get('allow')).toBe('GET, HEAD, PATCH');
		expect((await restOk(fx.a, 'GET', `/games/${fx.game}`)).title).toBe('Azul');
	});

	test('a preflight request of the browser (OPTIONS) gets no permission', async () => {
		const reply = await rest(fx.a, 'OPTIONS', '/games', undefined, {
			origin: 'https://evil.example',
			'access-control-request-method': 'POST',
			'access-control-request-headers': 'authorization'
		});
		expect(reply.status).toBe(405);
		expect([...reply.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
	});

	test('a foreign origin is rejected even with a valid key', async () => {
		const reply = await rest(fx.a, 'GET', '/games', undefined, { origin: 'https://evil.example' });
		expect(reply.status).toBe(403);
		expect(reply.body.error.code).toBe('cross_origin');
	});

	test('the app’s own origin is allowed', async () => {
		expect((await rest(fx.a, 'GET', '/games', undefined, { origin: app })).status).toBe(200);
	});

	test('a body above the size limit of the server (512 KB) gives 413 in the error format', async () => {
		const rows = Array.from({ length: 250 }, () => ({ title: 'x'.repeat(100), location: 'Shelf', note: 'n'.repeat(2000) }));
		const body = JSON.stringify({ dryRun: true, rows });
		expect(Buffer.byteLength(body)).toBeGreaterThan(512 * 1024);
		const reply = await rest(fx.a, 'POST', '/games/import', body);
		expect(reply.status).toBe(413);
		expect(reply.body.error.code).toBe('too_large');
	});

	test('requests with a body or POST need content-type: application/json, otherwise SvelteKit rejects them', async () => {
		// SvelteKit takes requests without a content type or with a form content type for forms of other sites.
		for (const contentType of [undefined, 'application/x-www-form-urlencoded']) {
			const headers: Record<string, string> = { authorization: `Bearer ${fx.a}` };
			if (contentType) headers['content-type'] = contentType;
			const response = await fetch(`${app}/api/v1/games/${fx.game}/archive`, {
				method: 'POST',
				headers
			});
			expect(response.status).toBe(403);
		}
		expect((await restOk(fx.a, 'GET', `/games/${fx.game}`)).archivedAt).toBeNull();
	});

	test('GET /games/played-before and /games/import do not exist (only POST)', async () => {
		for (const path of ['/games/played-before', '/games/import']) {
			const reply = await rest(fx.a, 'GET', path);
			expect(reply.status).toBe(405);
			expect(reply.headers.get('allow')).toBe('POST');
		}
	});
});

test('a session cookie alone is not enough for /api/v1', async ({ page }) => {
	await page.goto('/games');
	await page.getByRole('button', { name: 'anna' }).click();
	await expect(page).toHaveURL('/games');

	const read = await page.request.get('/api/v1/games');
	expect(read.status()).toBe(401);
	const write = await page.request.post('/api/v1/locations', {
		headers: { 'content-type': 'application/json' },
		data: { name: 'By cookie' }
	});
	expect(write.status()).toBe(401);
});

test('both lists of recommended player counts go in over REST, can be changed and come back', async () => {
	const location = await newLocation(fx.a);
	const game = await newGame(fx.a, location, {
		title: 'With recommendation',
		minPlayers: 2,
		maxPlayers: 5,
		bestPlayers: [4, 3, 4],
		poorPlayers: [2],
		estimated: ['bestPlayers', 'poorPlayers']
	});
	expect(Object.keys(game).sort()).toEqual(GAME_FIELDS);
	expect(game).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers', 'poorPlayers'] });

	// The list of matches carries both lists too, without there being a filter for them.
	const list = await rest(fx.a, 'GET', '/games?text=With%20recommendation');
	expect(list.body.games).toMatchObject([{ bestPlayers: [3, 4], poorPlayers: [2] }]);
	expect((await rest(fx.a, 'GET', '/games?bestPlayers=3')).status).toBe(400);

	// Change, empty and confirm (“estimated: []” applies to both lists).
	const changed = await restOk(fx.a, 'PATCH', `/games/${game.id}`, { poorPlayers: [] });
	expect(changed).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [], estimated: ['bestPlayers'] });
	expect(await restOk(fx.a, 'PATCH', `/games/${game.id}`, { estimated: [] })).toMatchObject({ estimated: [] });

	// Contradictions name the field the request changes.
	const both = await rest(fx.a, 'PATCH', `/games/${game.id}`, { poorPlayers: [3] });
	expect([both.status, both.body.error.field]).toEqual([400, 'poorPlayers']);
	const outside = await rest(fx.a, 'PATCH', `/games/${game.id}`, { maxPlayers: 3 });
	expect([outside.status, outside.body.error.field]).toEqual([400, 'maxPlayers']);
	expect(outside.body.error.message).toContain('includes 4');
});

test.describe('games', () => {
	test('create, search, change, move, archive, restore', async () => {
		const token = keyFor('rest-flow');
		const first = await newLocation(token);
		const second = await newLocation(token);
		const title = unique('Flow');

		const created = await restOk(
			token,
			'POST',
			'/games',
			{
				title: `  ${title}  `,
				locationId: first,
				minPlayers: 2,
				maxPlayers: 4,
				minMinutes: 20,
				maxMinutes: 40,
				complexity: 'light',
				categories: ['Cards', 'cards', 'Family'],
				motif: 'cauldron',
				estimated: ['complexity', 'categories', 'maxPlayers']
			},
			201
		);
		expect(created).toMatchObject({
			title,
			locationId: first,
			complexity: 'light',
			categories: ['Cards', 'Family'],
			motif: 'cauldron',
			estimated: ['maxPlayers', 'complexity', 'categories'],
			archivedAt: null
		});
		expect(Object.keys(created).sort()).toEqual(GAME_FIELDS);

		const find = async (query: string) =>
			(await restOk(token, 'GET', `/games${query}`)).games.map((g: { id: number }) => g.id);
		const id = created.id;
		expect(await find(`?text=${encodeURIComponent(title.toUpperCase())}`)).toEqual([id]);
		expect(await find(`?locationId=${first}&players=3&maxMinutes=40&complexity=light&category=family`)).toEqual([id]);
		expect(await find(`?locationId=${second}`)).toEqual([]);
		expect(await find(`?locationId=${first}&players=5`)).toEqual([]);
		expect(await find(`?locationId=${first}&maxMinutes=30`)).toEqual([]);
		expect(await find(`?locationId=${first}&complexity=heavy`)).toEqual([]);
		expect(await find(`?locationId=${first}&archived=true`)).toEqual([]);

		// Move and confirm the estimate: if the patch changes no field that can be estimated, estimated replaces the list.
		const moved = await restOk(token, 'PATCH', `/games/${id}`, { locationId: second, estimated: ['categories'] });
		expect(moved).toMatchObject({ locationId: second, estimated: ['categories'] });
		expect(await find(`?locationId=${second}`)).toEqual([id]);
		expect((await restOk(token, 'GET', `/games?locationId=${second}`)).games[0].motif).toBe('cauldron');
		expect((await restOk(token, 'PATCH', `/games/${id}`, { motif: null })).motif).toBeNull();
		expect((await restOk(token, 'GET', `/games/${id}`)).locationId).toBe(second);

		// Archiving keeps the location; the game is just no longer on the shelf there.
		const archived = await restOk(token, 'POST', `/games/${id}/archive`, {});
		expect(archived.locationId).toBe(second);
		expect(archived.archivedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(await find(`?locationId=${second}`)).toEqual([]);
		expect(await find(`?archived=true&locationId=${second}&text=${encodeURIComponent(title)}`)).toEqual([id]);

		// Without a location it returns to its old one, with a location it moves.
		const back = await restOk(token, 'POST', `/games/${id}/restore`, {});
		expect(back).toMatchObject({ locationId: second, archivedAt: null });
		// Archiving is just as valid without a body.
		const again = await rest(token, 'POST', `/games/${id}/archive`);
		expect(again.status).toBe(200);
		const restored = await restOk(token, 'POST', `/games/${id}/restore`, { locationId: first });
		expect(restored).toMatchObject({ locationId: first, archivedAt: null });
		expect(await find(`?locationId=${first}`)).toEqual([id]);

		const wrong = await rest(token, 'POST', `/games/${id}/restore`, { locationId: 'one' });
		expect(wrong.status).toBe(400);
		expect(wrong.body.error.field).toBe('locationId');
	});

	test('changes are checked', async () => {
		const token = keyFor('rest-flow');
		const location = await newLocation(token);
		const game = await newGame(token, location, { minPlayers: 3 });
		for (const [patch, field] of [
			[{ maxPlayers: 2 }, 'maxPlayers'],
			[{ locationId: 999999 }, 'locationId'],
			[{ unknown: 1 }, 'unknown'],
			[{ motif: 'dragon' }, 'motif'],
			[{ estimated: ['title'] }, 'estimated']
		] as const) {
			const reply = await rest(token, 'PATCH', `/games/${game.id}`, patch);
			expect(reply.status, JSON.stringify(patch)).toBe('locationId' in patch ? 404 : 400);
			expect(reply.body.error.field).toBe(field);
		}
	});

	test('“played before” for several games, all or nothing', async () => {
		const token = keyFor('rest-flow');
		const location = await newLocation(token);
		const one = await newGame(token, location);
		const two = await newGame(token, location);
		expect(await restOk(token, 'POST', '/games/played-before', { ids: [one.id, two.id], value: true })).toEqual({
			updated: 2
		});
		expect((await restOk(token, 'GET', `/games/${one.id}`)).playedBefore).toBe(true);
		const partly = await rest(token, 'POST', '/games/played-before', { ids: [one.id, 999999], value: false });
		expect(partly.status).toBe(404);
		expect((await restOk(token, 'GET', `/games/${one.id}`)).playedBefore).toBe(true);
		const bad = await rest(token, 'POST', '/games/played-before', { ids: [one.id], value: 'yes' });
		expect(bad.status).toBe(400);
		expect(bad.body.error.field).toBe('value');
		const notNumbers = await rest(token, 'POST', '/games/played-before', { ids: [one.id, 'a'], value: true });
		expect(notNumbers.status).toBe(400);
		expect(notNumbers.body.error).toEqual({
			code: 'invalid',
			message: 'The games must be given as a list of ids.',
			field: 'ids'
		});
		const extra = await rest(token, 'POST', '/games/played-before', { ids: [], value: null, extra: 1 });
		expect(extra.status).toBe(400);
		expect(extra.body.error.field).toBe('extra');
	});

	test('search filters: unknown and wrong values give 400 with the field', async () => {
		const token = keyFor('rest-flow');
		for (const [query, field] of [
			['?bogus=1', 'bogus'],
			['?players=abc', 'players'],
			['?players=0', 'players'],
			['?maxMinutes=1.5', 'maxMinutes'],
			['?complexity=huge', 'complexity'],
			['?archived=yes', 'archived'],
			['?players=2&players=3', 'players'],
			['?locationId=999999', 'locationId']
		]) {
			const reply = await rest(token, 'GET', `/games${query}`);
			expect(reply.status, query).toBe(query === '?locationId=999999' ? 404 : 400);
			expect(reply.body.error.field, query).toBe(field);
		}
		expect((await rest(token, 'GET', '/statistics?x=1')).status).toBe(400);
		expect((await rest(token, 'GET', '/locations?x=1')).status).toBe(400);
	});
});

test.describe('bulk import', () => {
	test('the dry run shows the result and creates nothing, the real run creates', async () => {
		const token = keyFor('rest-flow');
		const name = unique('Import place');
		await newLocation(token, name);
		const other = await newLocation(token);
		const title = unique('Import');
		const rows = [
			{ title, location: name, minPlayers: 2, estimated: ['minPlayers'] },
			{ title: `${title} Two`, location: name.toUpperCase() },
			{ title: '', location: name },
			{ title: 'Nowhere', location: 'Does not exist' }
		];

		const dry = await restOk(token, 'POST', '/games/import', { dryRun: true, rows });
		expect(dry.dryRun).toBe(true);
		expect(dry.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'error']);
		expect(dry.rows[0]).not.toHaveProperty('gameId');
		expect((await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games).toEqual([]);

		const real = await restOk(token, 'POST', '/games/import', { dryRun: false, rows });
		expect(real.dryRun).toBe(false);
		expect(real.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'error']);
		const games = (await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games;
		expect(games.map((game: { id: number }) => game.id)).toEqual([real.rows[0].gameId, real.rows[1].gameId]);

		const again = await restOk(token, 'POST', '/games/import', {
			dryRun: false,
			rows: [rows[0], { title, location: (await restOk(token, 'GET', '/locations')).locations.find((l: { id: number }) => l.id === other).name }]
		});
		expect(again.rows.map((row: { status: string }) => row.status)).toEqual(['duplicate', 'created_elsewhere']);
	});

	test('dryRun is a required field, shape and number are checked', async () => {
		const token = keyFor('rest-flow');
		const missing = await rest(token, 'POST', '/games/import', { rows: [] });
		expect(missing.status).toBe(400);
		expect(missing.body.error.field).toBe('dryRun');
		expect(missing.body.error.message).toBe('dryRun must be true or false.');
		expect((await rest(token, 'POST', '/games/import', { dryRun: true })).body.error.field).toBe('rows');
		expect((await rest(token, 'POST', '/games/import', { dryRun: true, rows: [], x: 1 })).body.error.field).toBe('x');
		const tooMany = await rest(token, 'POST', '/games/import', {
			dryRun: true,
			rows: Array.from({ length: 201 }, () => ({ title: 'A', location: 'B' }))
		});
		expect(tooMany.status).toBe(400);
		expect(tooMany.body.error.field).toBe('rows');
	});

	test('200 realistic rows with all details fit into the size limit of the server (512 KB)', async () => {
		const token = keyFor('rest-import');
		const place = unique('Large shelf in the living room');
		await newLocation(token, place);
		const note =
			'Bought at the Spiel fair in Essen, the expansion is still missing. The box is dented at one corner, ' +
			'the rules are included in German and English. Good with two, with more people it takes longer.';
		const rows = Array.from({ length: 200 }, (_, index) => ({
			title: `Catan: Cities and Knights, anniversary edition ${index + 1}`,
			location: place,
			minPlayers: 2,
			maxPlayers: 5,
			minMinutes: 45,
			maxMinutes: 90,
			complexity: 'medium',
			categories: ['Family', 'Trading', 'Building', 'Dice', 'Negotiation', 'Classic'],
			note,
			color: 8,
			motif: 'island',
			playedBefore: true,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers', 'minMinutes', 'maxMinutes', 'complexity', 'categories']
		}));
		const bytes = Buffer.byteLength(JSON.stringify({ dryRun: true, rows }));
		// The adapter rejects bodies above 512 KB. Realistic rows stay far below that but are
		// not tiny.
		expect(bytes).toBeGreaterThan(100 * 1024);
		expect(bytes).toBeLessThan(256 * 1024);

		const dry = await rest(token, 'POST', '/games/import', { dryRun: true, rows });
		expect(dry.status).toBe(200);
		expect(dry.body.rows).toHaveLength(200);
		expect(new Set(dry.body.rows.map((row: { status: string }) => row.status))).toEqual(new Set(['created']));

		const real = await rest(token, 'POST', '/games/import', { dryRun: false, rows });
		expect(real.status).toBe(200);
		expect((await restOk(token, 'GET', '/games')).games).toHaveLength(200);
	});
});

test('GET /games?text= says when the titles are only similar', async () => {
	const token = keyFor('rest-similar');
	const location = await newLocation(token);
	for (const title of ['Ticket to Ride: Europe', 'Orléans', 'Wingspan: Europe', 'Wingspan']) await newGame(token, location, { title });
	const found = async (text: string) => {
		const { games, onlySimilar } = await restOk(token, 'GET', `/games?text=${encodeURIComponent(text)}`);
		return [onlySimilar, ...games.map(({ title }: { title: string }) => title)];
	};
	expect(await found('Wingpsan')).toEqual([true, 'Wingspan', 'Wingspan: Europe']);
	expect(await found('Orleans')).toEqual([true, 'Orléans']);
	expect(await found('Ticket to Ride Europe')).toEqual([true, 'Ticket to Ride: Europe']);
	expect(await found('ride europe ticket')).toEqual([true, 'Ticket to Ride: Europe']);
	expect(await found('europe')).toEqual([false, 'Ticket to Ride: Europe', 'Wingspan: Europe']);
	expect(await found('Terraforming')).toEqual([false]);
	expect(Object.keys(await restOk(token, 'GET', '/games'))).toEqual(['games']);
	expect((await restOk(keyFor('rest-similar-other'), 'GET', '/games?text=Wingpsan')).games).toEqual([]);
});

test.describe('locations, players and plays', () => {
	test('create and list locations and players', async () => {
		const token = keyFor('rest-people');
		const first = await restOk(token, 'POST', '/locations', { name: ' Shelf ' }, 201);
		expect(first).toEqual({ id: expect.any(Number), name: 'Shelf', isMain: true, gameCount: 0 });
		const second = await restOk(token, 'POST', '/locations', { name: 'Basement' }, 201);
		expect(second.isMain).toBe(false);
		await newGame(token, second.id);
		expect((await restOk(token, 'GET', '/locations')).locations).toEqual([first, { ...second, gameCount: 1 }]);

		const zoe = await restOk(token, 'POST', '/players', { name: 'Zoe' }, 201);
		const anna = await restOk(token, 'POST', '/players', { name: 'Änne' }, 201);
		expect(zoe).toEqual({ id: expect.any(Number), name: 'Zoe' });
		expect((await restOk(token, 'GET', '/players')).players).toEqual([anna, zoe]);
		expect((await rest(token, 'POST', '/players', { name: 'ZOE' })).status).toBe(409);
		for (const body of [{}, { name: 5 }, { name: 'x', extra: true }, []]) {
			const reply = await rest(token, 'POST', '/players', body);
			expect(reply.status, JSON.stringify(body)).toBe(400);
		}
	});

	test('log plays (repeatable), list, change, delete', async () => {
		const token = keyFor('rest-plays');
		const location = await newLocation(token);
		const game = await newGame(token, location);
		const other = await newGame(token, location);
		const requestId = unique('request-xxxxxxxx');

		const created = await restOk(
			token,
			'POST',
			'/plays',
			{ gameId: game.id, playedOn: '2026-03-01', newPlayers: ['Mia', 'Tom'], note: 'Close', requestId },
			201
		);
		expect(created).toMatchObject({
			game: { id: game.id, title: game.title },
			playedOn: '2026-03-01',
			locationId: location,
			note: 'Close'
		});
		expect(created.players.map((p: { name: string }) => p.name)).toEqual(['Mia', 'Tom']);
		expect(created.locationName).toEqual(expect.any(String));

		const repeated = await restOk(token, 'POST', '/plays', { gameId: game.id, requestId }, 201);
		expect(repeated.id).toBe(created.id);
		expect((await restOk(token, 'GET', `/plays?gameId=${game.id}`)).plays).toHaveLength(1);

		await restOk(token, 'POST', '/plays', { gameId: other.id, playedOn: '2026-02-01' }, 201);
		const ids = async (query: string) =>
			(await restOk(token, 'GET', `/plays${query}`)).plays.map((p: { playedOn: string }) => p.playedOn);
		expect(await ids('')).toEqual(['2026-03-01', '2026-02-01']);
		expect(await ids('?from=2026-02-15')).toEqual(['2026-03-01']);
		expect(await ids('?to=2026-02-15')).toEqual(['2026-02-01']);
		expect(await ids('?limit=1')).toEqual(['2026-03-01']);
		expect(await ids(`?gameId=${other.id}`)).toEqual(['2026-02-01']);
		// total counts all matching plays, even if limit shortens the list.
		const total = async (query: string) => (await restOk(token, 'GET', `/plays${query}`)).total;
		expect(await total('')).toBe(2);
		expect(await total('?limit=1')).toBe(2);
		expect(await total('?from=2026-02-15&limit=1')).toBe(1);
		expect(await total(`?gameId=${game.id}`)).toBe(1);

		// Without locationId the place stays, with null it disappears along with its name.
		const edited = await restOk(token, 'PATCH', `/plays/${created.id}`, { note: null, playerIds: [] });
		expect(edited).toMatchObject({ note: null, players: [], locationId: location, locationName: created.locationName });
		const cleared = await restOk(token, 'PATCH', `/plays/${created.id}`, { locationId: null });
		expect(cleared).toMatchObject({ locationId: null, locationName: null });

		const response = await rest(token, 'DELETE', `/plays/${created.id}`);
		expect(response.status).toBe(204);
		expect(response.body).toBeNull();
		expect((await rest(token, 'DELETE', `/plays/${created.id}`)).status).toBe(404);
		expect(await ids('')).toEqual(['2026-02-01']);
		expect(await total('')).toBe(1);
	});

	test('GET /plays stops at 100 and gives all plays in total', async () => {
		const token = keyFor('rest-many-plays');
		const game = await newGame(token, await newLocation(token));
		for (let i = 0; i < 101; i++) await restOk(token, 'POST', '/plays', { gameId: game.id, playedOn: '2026-01-01' }, 201);
		const standard = await restOk(token, 'GET', '/plays');
		expect([standard.plays.length, standard.total]).toEqual([100, 101]);
		const all = await restOk(token, 'GET', '/plays?limit=500');
		expect([all.plays.length, all.total]).toEqual([101, 101]);
	});

	test('plays are checked', async () => {
		const token = keyFor('rest-plays');
		const game = await newGame(token, await newLocation(token));
		for (const [method, path, body, status, field] of [
			['POST', '/plays', { gameId: game.id, playedOn: '2999-01-01' }, 400, 'playedOn'],
			['POST', '/plays', { gameId: game.id, playedOn: '2026-02-30' }, 400, 'playedOn'],
			['POST', '/plays', { gameId: 999999 }, 404, 'gameId'],
			['POST', '/plays', { playerIds: [1] }, 400, 'gameId'],
			['POST', '/plays', { gameId: game.id, extra: 1 }, 400, 'extra'],
			['POST', '/plays', { gameId: game.id, playerIds: [999999] }, 404, 'playerIds'],
			['GET', '/plays?limit=501', undefined, 400, 'limit'],
			['GET', '/plays?from=yesterday', undefined, 400, 'from'],
			['GET', '/plays?gameId=999999', undefined, 404, 'gameId'],
			['GET', '/plays?bogus=1', undefined, 400, 'bogus'],
			['PATCH', '/plays/999999', { note: 'x' }, 404, undefined]
		] as const) {
			const reply = await rest(token, method, path, body);
			expect(reply.status, `${method} ${path} ${JSON.stringify(body)}`).toBe(status);
			expect(reply.body.error.field).toBe(field);
		}
	});

	test('the statistics, like all games of the API, only say whether there is a picture, never its identifier', async () => {
		const token = keyFor('rest-stats-picture');
		const location = await newLocation(token);
		const withPicture = await newGame(token, location, { title: 'With picture' });
		const withoutPicture = await newGame(token, location, { title: 'Without picture' });
		const unplayed = await newGame(token, location, { title: 'Unplayed', playedBefore: false });
		const unmarked = await newGame(token, location, { title: 'Unmarked' });
		const imageId = 'a1b2c3d4'.repeat(4);
		withDb((db) => db.prepare('UPDATE games SET image_id = ? WHERE id IN (?, ?, ?)').run(imageId, withPicture.id, unplayed.id, unmarked.id));
		for (const game of [withPicture, withoutPicture]) {
			await restOk(token, 'POST', '/plays', { gameId: game.id, playedOn: '2026-01-01' }, 201);
		}

		const stats = await restOk(token, 'GET', '/statistics');
		expect(JSON.stringify(stats)).not.toContain(imageId);
		expect(JSON.stringify(stats)).not.toContain('imageId');
		const hasImage = (games: { id: number; hasImage: boolean }[]) => Object.fromEntries(games.map((game) => [game.id, game.hasImage]));
		expect(hasImage(stats.mostPlayed.map((entry: { game: any }) => entry.game))).toEqual({ [withPicture.id]: true, [withoutPicture.id]: false });
		expect(hasImage(stats.longestAgo.map((entry: { game: any }) => entry.game))).toEqual({ [withPicture.id]: true, [withoutPicture.id]: false });
		expect(hasImage(stats.neverPlayed)).toEqual({ [unplayed.id]: true });
		expect(hasImage(stats.noPlayYet)).toEqual({ [unmarked.id]: true });
		// Every game in the statistics has the same fields as in the lists of games.
		const listed = (await restOk(token, 'GET', '/games')).games.find((game: { id: number }) => game.id === withPicture.id);
		expect(stats.mostPlayed.find((entry: { game: { id: number } }) => entry.game.id === withPicture.id).game).toEqual(listed);
	});

	test('the statistics return all lists', async () => {
		const token = keyFor('rest-stats');
		const location = await newLocation(token);
		const played = await newGame(token, location, { title: 'Played' });
		const never = await newGame(token, location, { title: 'Never', playedBefore: false });
		const unknown = await newGame(token, location, { title: 'Unknown' });
		await restOk(token, 'POST', '/plays', { gameId: played.id, playedOn: '2026-01-01' }, 201);
		await restOk(token, 'POST', '/plays', { gameId: played.id, playedOn: '2026-01-02' }, 201);

		const stats = await restOk(token, 'GET', '/statistics');
		expect(Object.keys(stats).sort()).toEqual(['longestAgo', 'mostPlayed', 'neverPlayed', 'noPlayYet', 'today', 'wins']);
		expect(stats.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(stats.mostPlayed).toEqual([{ game: expect.objectContaining({ id: played.id }), count: 2, rank: 1 }]);
		expect(stats.longestAgo).toEqual([
			{ game: expect.objectContaining({ id: played.id }), lastPlayed: '2026-01-02', days: expect.any(Number), rank: 1 }
		]);
		expect(stats.neverPlayed.map((g: { id: number }) => g.id)).toEqual([never.id]);
		expect(stats.noPlayYet.map((g: { id: number }) => g.id)).toEqual([unknown.id]);
	});
});

test('expansions: added, changed, used in a play and deleted', async () => {
	const key = keyFor(freshUser('rest-expansions'));
	const game = await newGame(key, await newLocation(key));
	const added = await restOk(key, 'POST', `/games/${game.id}/expansions`, { name: 'Leaders', year: 2021 }, 201);
	expect(added).toMatchObject({ gameId: game.id, name: 'Leaders', year: 2021, rulesUrl: null });
	await restOk(key, 'PATCH', `/expansions/${added.id}`, { maxPlayers: 8 });
	const { gameId: _, ...expansion } = { ...added, maxPlayers: 8 };
	expect((await restOk(key, 'GET', `/games/${game.id}`)).expansions).toEqual([expansion]);
	await restOk(key, 'POST', '/plays', { gameId: game.id, expansionIds: [added.id] }, 201);
	await restOk(key, 'DELETE', `/expansions/${added.id}`, undefined, 204);
	expect((await restOk(key, 'GET', '/plays')).plays[0].expansions).toEqual([{ id: null, name: 'Leaders' }]);
	expect((await rest(key, 'DELETE', `/expansions/${added.id}`)).status).toBe(404);
});

test('up to 999 players over REST, for games and expansions', async () => {
	const key = keyFor(freshUser('rest-crowd'));
	const location = await newLocation(key);
	const game = await newGame(key, location, { title: 'Crowd', minPlayers: 1, maxPlayers: 100 });
	expect(game.maxPlayers).toBe(100);
	const added = await restOk(key, 'POST', `/games/${game.id}/expansions`, { name: 'More', maxPlayers: 999 }, 201);
	expect(added.maxPlayers).toBe(999);
	expect((await restOk(key, 'GET', '/games?players=100')).games).toMatchObject([{ id: game.id }]);
	const message = 'The number of players must be a whole number from 1 to 999.';
	for (const count of [0, 1000]) {
		for (const [method, path, body] of [
			['POST', '/games', { title: 'No', locationId: location, maxPlayers: count }],
			['PATCH', `/games/${game.id}`, { maxPlayers: count }],
			['PATCH', `/expansions/${added.id}`, { maxPlayers: count }],
			['GET', `/games?players=${count}`, undefined]
		] as const) {
			const refused = await rest(key, method, path, body);
			expect([refused.status, refused.body.error.message], `${method} ${path}`).toEqual([400, message]);
		}
	}
});

test('a play with up to 999 people over REST, logged and changed', async () => {
	const key = keyFor(freshUser('rest-big-play'));
	const game = await newGame(key, await newLocation(key));
	const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix} ${i}`);
	const body = { gameId: game.id, newPlayers: many('Player', 500), guests: many('Guest', 499) };
	const play = await restOk(key, 'POST', '/plays', body, 201);
	expect([play.players.length, play.guests.length]).toEqual([500, 499]);
	for (const [method, path, change] of [
		['POST', '/plays', { ...body, guests: many('Guest', 500) }],
		['PATCH', `/plays/${play.id}`, { guests: many('Guest', 500) }]
	] as const) {
		const refused = await rest(key, method, path, change);
		expect([refused.status, refused.body.error.message]).toEqual([400, 'A play can have at most 999 players.']);
	}
});

test('guests over REST: in the play and the export of nobody else, never in the list of players', async () => {
	const key = keyFor(freshUser('rest-guests'));
	const game = await newGame(key, await newLocation(key));
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, guests: ['Jonas', 'Eva'] }, 201);
	expect(play.guests).toEqual([{ id: expect.any(Number), name: 'Jonas' }, { id: expect.any(Number), name: 'Eva' }]);
	expect(await restOk(key, 'GET', '/players')).toEqual({ players: [], former: [] });
	const changed = await restOk(key, 'PATCH', `/plays/${play.id}`, { guests: [], newPlayers: ['Jonas'] });
	expect(changed).toMatchObject({ players: [{ name: 'Jonas' }], guests: [] });
	const wrong = await rest(key, 'PATCH', `/plays/${play.id}`, { guests: 'Jonas' });
	expect([wrong.status, wrong.body.error.field]).toEqual([400, 'guests']);
	expect((await rest(fx.b, 'PATCH', `/plays/${play.id}`, { guests: ['X'] })).status).toBe(404);
});

test('a guest who becomes a player over REST is one person with one win, in the play, the list and the statistics', async () => {
	const key = keyFor(freshUser('rest-guest-player'));
	const game = await newGame(key, await newLocation(key));
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, guests: ['Jonas', 'Eva'], winners: ['Jonas'] }, 201);
	const once = { players: [{ name: 'Jonas' }], guests: [{ name: 'Eva' }], winners: ['Jonas'] };
	expect((await rest(fx.b, 'PATCH', `/plays/${play.id}`, { newPlayers: ['Jonas'] })).status).toBe(404);
	expect(await restOk(key, 'PATCH', `/plays/${play.id}`, { newPlayers: ['Jonas'] })).toMatchObject(once);
	expect((await restOk(key, 'GET', '/plays')).plays).toMatchObject([once]);
	expect((await restOk(key, 'GET', '/statistics')).wins).toMatchObject([{ won: 1, plays: 1 }]);
});

test('who won over REST: only people of the play, a cooperative game together, counted in the statistics', async () => {
	const key = keyFor(freshUser('rest-winners'));
	const home = await newLocation(key);
	const game = await newGame(key, home);
	const coop = await newGame(key, home, { mode: 'cooperative' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Anna', 'Ben'], guests: ['Jonas'], winners: ['Anna', 'Jonas'] }, 201);
	expect(play).toMatchObject({ winners: ['Anna', 'Jonas'], won: null });
	expect(await restOk(key, 'PATCH', `/plays/${play.id}`, { guests: [] })).toMatchObject({ winners: ['Anna'], won: null });
	expect(await restOk(key, 'POST', '/plays', { gameId: coop.id, won: false }, 201)).toMatchObject({ winners: [], won: false });
	for (const [body, field] of [
		[{ winners: ['Jonas'] }, 'winners'],
		[{ winners: 'Anna' }, 'winners'],
		[{ won: true }, 'won'],
		[{ gameId: coop.id, winners: ['Anna'] }, 'winners']
	] as const) {
		const wrong = await rest(key, 'PATCH', `/plays/${play.id}`, body);
		expect([wrong.status, wrong.body.error.field], JSON.stringify(body)).toEqual([400, field]);
	}
	expect((await restOk(key, 'GET', '/statistics')).wins).toEqual([
		{ player: play.players[0], won: 1, plays: 1 },
		{ player: play.players[1], won: 0, plays: 1 }
	]);
	expect((await rest(fx.b, 'PATCH', `/plays/${play.id}`, { winners: [] })).status).toBe(404);
});
