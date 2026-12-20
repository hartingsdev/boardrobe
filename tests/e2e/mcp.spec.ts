import { expect, test } from '../support/test';
import {
	app,
	connect,
	freshUser,
	keyFor,
	newGame,
	newLocation,
	restOk,
	unique
} from '../support/api';

// The accounts of this file are called mcp-*; other files run in parallel on the same database.
const READING = [
	'check_connection',
	'search_games',
	'get_game',
	'list_locations',
	'list_categories',
	'list_tags',
	'list_players',
	'list_plays',
	'get_stats'
];

interface Outcome {
	isError: boolean;
	text: string;
	data: any;
}

async function callAs(token: string, name: string, args: Record<string, unknown> = {}): Promise<Outcome> {
	const client = await connect(token);
	try {
		const result = await client.callTool({ name, arguments: args });
		const [content] = result.content as { type: string; text: string }[];
		const isError = result.isError === true;
		if (!isError) expect(result.structuredContent).toEqual(JSON.parse(content.text));
		return { isError, text: content.text, data: result.structuredContent };
	} finally {
		await client.close();
	}
}

const toolNames = async (token: string) => {
	const client = await connect(token);
	try {
		return (await client.listTools()).tools.map((tool) => tool.name);
	} finally {
		await client.close();
	}
};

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
	const user = freshUser('mcp-a');
	const a = keyFor(user);
	const location = await newLocation(a, 'Living room');
	const game = await newGame(a, location, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		categories: ['Tile-laying'],
		tags: ['Portugal'],
		expansions: [{ name: 'Crystal Mosaic' }]
	});
	const play = await restOk(a, 'POST', '/plays', { gameId: game.id, playedOn: '2026-01-15', newPlayers: ['Ben'] }, 201);
	fx = { a, aReadOnly: keyFor(user, true), b: keyFor(freshUser('mcp-b')), location, game: game.id, expansion: game.expansions[0].id, play: play.id };
	snapshot = await seen(a);
});

interface Row {
	tool: string;
	args: (f: Fixture) => Record<string, unknown>;
	write: boolean;
	/** What account b experiences with ids of a. */
	foreign: (outcome: Outcome) => void;
}

const notThere = (outcome: Outcome) => {
	expect(outcome.isError).toBe(true);
	expect(outcome.text).toMatch(/doesn’t exist/);
};
const empty = (key: string) => (outcome: Outcome) => {
	expect(outcome.isError).toBe(false);
	expect(outcome.data[key]).toEqual([]);
};

const ROWS: Row[] = [
	{ tool: 'check_connection', args: () => ({}), write: false, foreign: (o) => expect(o.data.ok).toBe(true) },
	{ tool: 'search_games', args: () => ({}), write: false, foreign: (o) => expect(o.data).toEqual({ total: 0, games: [] }) },
	{ tool: 'get_game', args: (f) => ({ id: f.game }), write: false, foreign: notThere },
	{
		tool: 'create_game',
		args: (f) => ({ title: 'Foreign', locationId: f.location }),
		write: true,
		foreign: notThere
	},
	{ tool: 'update_game', args: (f) => ({ id: f.game, note: 'foreign' }), write: true, foreign: notThere },
	{ tool: 'add_expansion', args: (f) => ({ gameId: f.game, name: 'Foreign' }), write: true, foreign: notThere },
	{ tool: 'update_expansion', args: (f) => ({ id: f.expansion, name: 'Foreign' }), write: true, foreign: notThere },
	{ tool: 'delete_expansion', args: (f) => ({ id: f.expansion }), write: true, foreign: notThere },
	{ tool: 'archive_game', args: (f) => ({ id: f.game }), write: true, foreign: notThere },
	{
		tool: 'restore_game',
		args: (f) => ({ id: f.game, locationId: f.location }),
		write: true,
		foreign: notThere
	},
	{
		tool: 'set_played_before',
		args: (f) => ({ ids: [f.game], value: true }),
		write: true,
		foreign: notThere
	},
	{
		tool: 'import_games',
		args: () => ({ dryRun: false, rows: [{ title: 'Foreign', location: 'Living room' }] }),
		write: true,
		foreign: (o) => {
			expect(o.isError).toBe(false);
			expect(o.data.rows.map((row: { status: string }) => row.status)).toEqual(['error']);
		}
	},
	{ tool: 'list_locations', args: () => ({}), write: false, foreign: empty('locations') },
	{
		// A location of its own in b is allowed; a does not get it (see below).
		tool: 'create_location',
		args: () => ({ name: 'Only in b' }),
		write: true,
		foreign: (o) => expect(o.isError).toBe(false)
	},
	{ tool: 'list_categories', args: () => ({}), write: false, foreign: (o) => expect(JSON.stringify(o.data)).not.toContain('Tile-laying') },
	{ tool: 'list_tags', args: () => ({}), write: false, foreign: (o) => expect(JSON.stringify(o.data)).not.toContain('Portugal') },
	{ tool: 'list_players', args: () => ({}), write: false, foreign: empty('players') },
	{
		tool: 'create_player',
		args: () => ({ name: 'Only in b' }),
		write: true,
		foreign: (o) => expect(o.isError).toBe(false)
	},
	{
		tool: 'list_plays',
		args: () => ({}),
		write: false,
		foreign: (o) => expect(o.data).toEqual({ plays: [], total: 0 })
	},
	{ tool: 'log_play', args: (f) => ({ gameId: f.game }), write: true, foreign: notThere },
	{ tool: 'update_play', args: (f) => ({ id: f.play, note: 'foreign' }), write: true, foreign: notThere },
	{ tool: 'delete_play', args: (f) => ({ id: f.play }), write: true, foreign: notThere },
	{
		tool: 'get_stats',
		args: () => ({}),
		write: false,
		foreign: (o) => {
			for (const list of ['mostPlayed', 'longestAgo', 'neverPlayed', 'noPlayYet', 'wins']) expect(o.data[list]).toEqual([]);
		}
	}
];

test('the table covers every tool the server offers', async () => {
	expect((await toolNames(fx.a)).sort()).toEqual(ROWS.map((row) => row.tool).sort());
	expect((await toolNames(fx.aReadOnly)).sort()).toEqual(READING.sort());
});

test.describe('access per tool', () => {
	for (const row of ROWS) {
		test.describe(row.tool, () => {
			test('without a token gives 401', async () => {
				const response = await fetch(`${app}/mcp`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
					body: JSON.stringify({
						jsonrpc: '2.0',
						id: 1,
						method: 'tools/call',
						params: { name: row.tool, arguments: row.args(fx) }
					})
				});
				expect(response.status).toBe(401);
			});

			test('with the token of b the data of a cannot be seen', async () => {
				row.foreign(await callAs(fx.b, row.tool, row.args(fx)));
			});

			test(row.write ? 'a read-only key does not see it and gets an error when calling it' : 'a read-only key may use it', async () => {
				const outcome = await callAs(fx.aReadOnly, row.tool, row.args(fx));
				if (row.write) {
					expect(await toolNames(fx.aReadOnly)).not.toContain(row.tool);
					expect(outcome.isError).toBe(true);
					expect(outcome.text).toContain('This key is read-only');
					expect(outcome.text).toContain(row.tool);
				} else {
					expect(outcome.isError).toBe(false);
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

// These overwrite or delete data; only creating, importing and restoring do not.
const DESTRUCTIVE = [
	'update_game',
	'update_expansion',
	'delete_expansion',
	'archive_game',
	'set_played_before',
	'update_play',
	'delete_play'
];

test('reading tools carry readOnlyHint, the overwriting and deleting ones destructiveHint', async () => {
	const client = await connect(fx.a);
	try {
		const { tools } = await client.listTools();
		expect(tools).toHaveLength(ROWS.length);
		for (const tool of tools) {
			expect(tool.annotations?.readOnlyHint, tool.name).toBe(READING.includes(tool.name));
			if (!READING.includes(tool.name)) {
				expect(tool.annotations?.destructiveHint, tool.name).toBe(DESTRUCTIVE.includes(tool.name));
			}
		}
	} finally {
		await client.close();
	}
});

test('both lists of recommended player counts go in over MCP, come back and can be changed', async () => {
	const location = await newLocation(fx.a);
	const created = await callAs(fx.a, 'create_game', {
		title: 'With recommendation',
		locationId: location,
		minPlayers: 2,
		maxPlayers: 5,
		bestPlayers: [4, 3],
		poorPlayers: [2],
		estimated: ['bestPlayers']
	});
	expect(created.isError, created.text).toBe(false);
	expect(created.data).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers'] });
	const id = created.data.id;
	const read = await callAs(fx.a, 'get_game', { id });
	expect(read.data).toEqual(created.data);
	const found = await callAs(fx.a, 'search_games', { text: 'With recommendation' });
	expect(found.data.games).toMatchObject([{ bestPlayers: [3, 4], poorPlayers: [2] }]);
	const changed = await callAs(fx.a, 'update_game', { id, bestPlayers: [], estimated: [] });
	expect(changed.data).toMatchObject({ bestPlayers: [], poorPlayers: [2], estimated: [] });
	const wrong = await callAs(fx.a, 'update_game', { id, poorPlayers: [9] });
	expect(wrong.isError).toBe(true);
	expect(wrong.text).toContain('at most 5');
	expect(wrong.text).toContain('(Field: poorPlayers)');
});

test('data is the same over REST and MCP, and the import first runs as a dry run', async () => {
	const token = keyFor('mcp-flow');
	const name = unique('Import place');
	await newLocation(token, name);
	const title = unique('From the photo');
	const rows = [{ title, location: name, minPlayers: 2, estimated: ['minPlayers'] }];

	const dry = await callAs(token, 'import_games', { rows });
	expect(dry.data.dryRun).toBe(true);
	expect(dry.data.rows.map((row: { status: string }) => row.status)).toEqual(['created']);
	expect((await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games).toEqual([]);

	const real = await callAs(token, 'import_games', { rows, dryRun: false });
	expect(real.data.dryRun).toBe(false);
	const viaRest = (await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games;
	expect(viaRest).toHaveLength(1);
	expect(viaRest[0]).toMatchObject({ id: real.data.rows[0].gameId, estimated: ['minPlayers'] });

	const viaMcp = await callAs(token, 'get_game', { id: viaRest[0].id });
	expect(viaMcp.data).toEqual(viaRest[0]);
	const play = await callAs(token, 'log_play', { gameId: viaRest[0].id, requestId: unique('request-xxxxxxxx') });
	expect((await restOk(token, 'GET', '/plays')).plays.map((p: { id: number }) => p.id)).toEqual([play.data.id]);
});

test('invalid inputs and domain errors come as a tool result with an English message', async () => {
	const token = keyFor('mcp-flow');
	const location = await newLocation(token);
	for (const [name, args, message] of [
		['create_game', { title: '', locationId: location }, 'Enter a title.'],
		['create_game', { title: 'X', locationId: location, unknown: 1 }, 'Unknown field: unknown.'],
		['get_game', { id: 999999 }, 'This game doesn’t exist.'],
		['search_games', { limit: 501 }, 'The limit must be a whole number from 1 to 500.'],
		['log_play', { gameId: 999999 }, 'This game doesn’t exist.'],
		['does_not_exist', {}, 'This tool doesn’t exist']
	] as const) {
		const outcome = await callAs(token, name, args);
		expect(outcome.isError, name).toBe(true);
		expect(outcome.text, name).toContain(message);
	}
});

test('search_games returns compact games with total and limit', async () => {
	const token = keyFor('mcp-list');
	const location = await newLocation(token);
	const prefix = unique('List');
	for (let i = 1; i <= 5; i++) await newGame(token, location, { title: `${prefix} ${i}`, note: 'not compact', color: 2 });
	const result = await callAs(token, 'search_games', { text: prefix, limit: 3 });
	expect(result.data.total).toBe(5);
	expect(result.data.games).toHaveLength(3);
	expect(Object.keys(result.data.games[0]).sort()).toEqual([
		'bestPlayers',
		'categories',
		'complexity',
		'expansions',
		'explainMinutes',
		'feel',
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
		'playedBefore',
		'poorPlayers',
		'setupMinutes',
		'tags',
		'title',
		'weight'
	]);
});
