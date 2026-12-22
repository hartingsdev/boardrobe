import { COLOR_NAMES } from '#lib/shared/poster-source.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Caller } from '#lib/server/auth/bearer.js';
import { loadConfig } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { ESTIMABLE, FEELS, MODES } from '#lib/shared/types.js';
import { createGame } from '#lib/server/domain/games.js';
import { createLocation, deleteLocation } from '#lib/server/domain/locations.js';
import { createPlay } from '#lib/server/domain/plays.js';
import { buildMcpServer } from '#lib/server/mcp.js';
import type { Owner } from '#lib/server/scope.js';
import { testDb } from '../support/db';

const config = loadConfig({
	ORIGIN: 'https://games.example.org',
	DATA_DIR: '/tmp/unused',
	BACKUP_DIR: '/tmp/unused',
	OIDC_ISSUER: 'https://id.example.org',
	OIDC_CLIENT_ID: 'client',
	OIDC_CLIENT_SECRET: 'secret',
	SESSION_SECRET: 'x'.repeat(32)
});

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
// Overwrite or delete data; only creating, importing and restoring do not.
const DESTRUCTIVE = [
	'update_game',
	'update_expansion',
	'delete_expansion',
	'archive_game',
	'set_played_before',
	'update_play',
	'delete_play'
];
const WRITING = [
	'create_game',
	'update_game',
	'add_expansion',
	'update_expansion',
	'delete_expansion',
	'archive_game',
	'restore_game',
	'set_played_before',
	'import_games',
	'create_location',
	'create_player',
	'log_play',
	'update_play',
	'delete_play'
];

let fixture: ReturnType<typeof testDb>;
let clients: Client[];
let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	fixture = testDb();
	clients = [];
	info = vi.spyOn(console, 'info').mockImplementation(() => {});
	error = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
	await Promise.all(clients.map((client) => client.close()));
	vi.restoreAllMocks();
});

/** Connects a client in the same process to the server for this account. */
async function connect(owner: Owner, readOnly = false, db: Database = fixture.db) {
	const caller: Caller = { owner, readOnly };
	const server = buildMcpServer(db, config, caller);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(clientSide);
	clients.push(client);
	return client;
}

interface Result {
	isError: boolean;
	text: string;
	data: Record<string, unknown> | undefined;
	json: any;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Result> {
	const result = await client.callTool({ name, arguments: args });
	const [content] = result.content as { type: string; text: string }[];
	expect(content.type).toBe('text');
	const isError = result.isError === true;
	return {
		isError,
		text: content.text,
		data: result.structuredContent as Record<string, unknown> | undefined,
		json: isError ? undefined : JSON.parse(content.text)
	};
}

/** Like `call`, but expects success; the text is then the same JSON as the structured content. */
async function ok(client: Client, name: string, args: Record<string, unknown> = {}) {
	const result = await call(client, name, args);
	expect(result.isError, result.text).toBe(false);
	expect(result.data).toEqual(result.json);
	return result.json;
}

const place = (name = 'Living room', account = fixture.a) => createLocation(fixture.db, account, name);
const game = (locationId: number, title: string, extra: object = {}, account = fixture.a) =>
	createGame(fixture.db, account, { title, locationId, ...extra });

describe('List of tools', () => {
	it('names all tools for access that may write, and only the reading ones for read-only access', async () => {
		const writer = await connect(fixture.a);
		expect((await writer.listTools()).tools.map((tool) => tool.name).sort()).toEqual(
			[...READING, ...WRITING].sort()
		);
		const reader = await connect(fixture.a, true);
		expect((await reader.listTools()).tools.map((tool) => tool.name).sort()).toEqual([...READING].sort());
	});

	it('marks reading tools with readOnlyHint and all that overwrite or delete data as destructive', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		for (const tool of tools) {
			expect(tool.annotations?.readOnlyHint, tool.name).toBe(READING.includes(tool.name));
			expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
			if (!READING.includes(tool.name)) {
				expect(tool.annotations?.destructiveHint, tool.name).toBe(DESTRUCTIVE.includes(tool.name));
			}
			expect(tool.title, tool.name).toMatch(/\S/);
			expect(tool.description, tool.name).toMatch(/\b(the|a|and|or|with)\b/);
		}
	});

	it('describes the input as a JSON schema with the field names of the REST API', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const schema = (name: string) =>
			tools.find((tool) => tool.name === name)!.inputSchema as {
				type: string;
				required?: string[];
				properties: Record<string, { default?: unknown; items?: { properties?: Record<string, unknown> } }>;
				additionalProperties?: boolean;
			};
		for (const tool of tools) expect(schema(tool.name).type).toBe('object');
		expect(schema('create_game').required).toEqual(['title']);
		expect(Object.keys(schema('create_game').properties).sort()).toEqual(
			['newExplainers', 'locationIds', 'tags', 'bestPlayers', 'color', 'complexity', 'estimated', 'locationId', 'maxMinutes', 'maxPlayers', 'minMinutes', 'minPlayers', 'motif', 'note', 'playedBefore', 'poorPlayers', 'categories', 'title', 'bggRatedOn', 'bggRating', 'bggUrl', 'description', 'edition', 'expansions', 'explainMinutes', 'explainerIds', 'feel', 'minAge', 'mode', 'rulesUrl', 'setupMinutes', 'weight', 'year'].sort()
		);
		expect(schema('update_game').required).toEqual(['id']);
		expect(schema('update_game').properties).toHaveProperty('locationId');
		expect(schema('search_games').properties).toHaveProperty('limit');
		expect(Object.keys(schema('update_play').properties)).not.toContain('requestId');
		expect(schema('log_play').properties).toHaveProperty('requestId');
		// The dry run is preset, and the rows describe `location` instead of `locationId`.
		const rows = schema('import_games').properties.rows;
		expect(schema('import_games').properties.dryRun.default).toBe(true);
		expect(schema('import_games').required).toEqual(['rows']);
		expect(Object.keys(rows.items?.properties ?? {})).toContain('location');
		expect(Object.keys(rows.items?.properties ?? {})).not.toContain('locationId');
		expect(Object.keys(rows.items?.properties ?? {})).toEqual(expect.arrayContaining(['bestPlayers', 'poorPlayers']));
		expect(Object.keys(schema('update_game').properties)).toEqual(expect.arrayContaining(['bestPlayers', 'poorPlayers']));
		const lists = schema('create_game').properties.bestPlayers as { type?: string; items?: { type?: string } };
		expect([lists.type, lists.items?.type]).toEqual(['array', 'integer']);
	});

	it('explains in the descriptions what matters', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const text = (name: string) => tools.find((tool) => tool.name === name)!.description!;
		// Steps of the import: read titles, name estimates, show the dry run, import after consent.
		for (const word of ['photo', 'estimated', 'dry run', 'agreed', 'status', 'created_elsewhere', 'duplicate', 'location']) {
			expect(text('import_games'), word).toContain(word);
		}
		expect(text('import_games')).toContain('500 KB');
		expect(text('update_game')).toMatch(/estimated[^]*you estimated/);
		// What “null empties the field” does not apply to: title, location, categories (with []) and estimated.
		expect(text('update_game')).toMatch(/null[^]*empties/);
		expect(text('update_game')).toMatch(/Exceptions[^]*title[^]*locationId[^]*categories[^]*\[\][^]*estimated/);
		expect(text('search_games')).toMatch(/bestPlayers[^]*poorPlayers/);
		expect(text('get_game')).toMatch(/bestPlayers[^]*poorPlayers/);
		// Archiving keeps the location; only deleting the location empties it.
		expect(text('archive_game')).toMatch(/keeps[^]*location/);
		expect(text('archive_game')).not.toMatch(/loses/);
		expect(text('restore_game')).toMatch(/old location/);
		expect(text('list_plays')).toMatch(/total[^]*limit|limit[^]*total/);
		expect(text('create_game')).toContain('estimated');
		expect(text('update_play')).toMatch(/locationId[^]*leave it out/);
		expect(text('update_play')).toContain('null');
		expect(text('log_play')).toContain('requestId');
		// The answer belongs to the one play, and only a person can give it.
		for (const name of ['log_play', 'update_play']) {
			expect(text(name), name).toMatch(/outcome[^]*this one play[^]*not[^]*the game/);
			expect(text(name), name).toMatch(/only if the user told you/i);
		}
		expect(text('list_plays')).toMatch(/outcome[^]*this one play[^]*not[^]*the game/);
		expect(text('search_games')).toMatch(/limit/);
		expect(text('get_stats')).toContain('mostPlayed');
	});

	it('asks for the motif that best fits the theme, and for leaving it out if none fits', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		for (const name of ['create_game', 'update_game', 'import_games']) {
			const tool = tools.find((entry) => entry.name === name)!;
			expect(tool.description, name).toMatch(/motif[^]*best fits the theme[^]*leave it out[^]*none fits/);
			expect(JSON.stringify(tool.inputSchema), name).toContain('"gem"');
			// The colour numbers do not say anything by themselves either.
			for (const [index, color] of COLOR_NAMES.entries()) expect(tool.description, name).toContain(`${index + 1} ${color}`);
		}
	});

	it('explains the recommended player counts with an example and asks for both lists as far as the AI knows them', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const text = (name: string) => tools.find((tool) => tool.name === name)!.description!;
		// The box allows a number of players; the lists say how well the game works with it.
		const create = text('create_game');
		expect(create).toMatch(/minPlayers[^]*maxPlayers[^]*box[^]*allows/);
		expect(create).toMatch(/bestPlayers[^]*works best with/);
		expect(create).toMatch(/poorPlayers[^]*not work so well with/);
		expect(create).toContain('minPlayers 2, maxPlayers 5, bestPlayers [3, 4], poorPlayers [2]');
		expect(create).toMatch(/within[^]*minPlayers[^]*maxPlayers/);
		expect(create).toMatch(/no number[^]*both lists/i);
		for (const name of ['create_game', 'update_game', 'import_games']) {
			expect(text(name), name).toMatch(/bestPlayers[^]*poorPlayers/);
			expect(text(name), name).toMatch(/only[^]*(as far as|what)[^]*you know/);
			expect(text(name), name).toMatch(/estimated[^]*bestPlayers|bestPlayers[^]*estimated/);
		}
		// The example appears only once.
		expect(tools.filter((tool) => tool.description!.includes('bestPlayers [3, 4]'))).toHaveLength(1);
		expect(text('update_game')).toMatch(/lists \([^)]*bestPlayers, poorPlayers[^)]*\) are emptied with \[\]/);
	});
});

describe('Further details', () => {
	it('explains the fixed values and forbids guessed links and ratings', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		for (const name of ['create_game', 'import_games']) {
			const { description, inputSchema } = tools.find((tool) => tool.name === name)!;
			for (const value of [...MODES, ...FEELS]) {
				expect(description, `${name} ${value}`).toContain(value);
				expect(JSON.stringify(inputSchema), `${name} ${value}`).toContain(`"${value}"`);
			}
			expect(description, name).toMatch(/bggRating[^]*never from memory/);
		}
		for (const name of ['create_game', 'update_game', 'import_games']) {
			const { description } = tools.find((tool) => tool.name === name)!;
			expect(description, name).toMatch(/link only if you found it and opened it[^]*never guess/);
			// The rows of the import refer to the schema instead of repeating the list.
			if (name === 'import_games') continue;
			for (const field of ESTIMABLE) expect(description, `${name} ${field}`).toContain(field);
		}
	});

	it('stores them when creating, changing and importing, and rejects wrong ones with their field', async () => {
		const client = await connect(fixture.a);
		const locationId = place('Shelf');
		const details = {
			weight: 2.27,
			categories: ['Strategy'],
			mode: 'competitive',
			feel: ['thinky'],
			explainMinutes: 10,
			rulesUrl: 'https://example.org/rules.pdf'
		};
		const created = await ok(client, 'create_game', { title: '7 Wonders', locationId, ...details });
		expect(created).toMatchObject({ ...details, complexity: 'medium' });
		expect(await ok(client, 'update_game', { id: created.id, mode: 'teams' })).toMatchObject({ ...details, mode: 'teams' });
		const { rows } = await ok(client, 'import_games', {
			dryRun: false,
			rows: [
				{ title: 'Azul', location: 'Shelf', ...details },
				{ title: 'Bad', location: 'Shelf', rulesUrl: 'javascript:alert(1)' }
			]
		});
		expect(rows.map(({ status }: { status: string }) => status)).toEqual(['created', 'error']);
		expect(await ok(client, 'get_game', { id: rows[0].gameId })).toMatchObject(details);
		const rejected = await call(client, 'update_game', { id: created.id, bggUrl: 'example.org' });
		expect(rejected.isError).toBe(true);
		expect(rejected.text).toMatch(/https:\/\/[^]*Field: bggUrl/);
	});
});

describe('Expansions', () => {
	it('come along with a new game, are changed one by one and can be named when logging a play', async () => {
		const client = await connect(fixture.a);
		const created = await ok(client, 'create_game', {
			title: '7 Wonders',
			locationId: place('Shelf'),
			expansions: [{ name: 'Leaders', year: 2021 }]
		});
		expect(created.expansions).toMatchObject([{ name: 'Leaders', year: 2021, rulesUrl: null }]);
		const cities = await ok(client, 'add_expansion', { gameId: created.id, name: 'Cities', maxPlayers: 8 });
		expect(cities).toMatchObject({ gameId: created.id, name: 'Cities', maxPlayers: 8 });
		expect(await ok(client, 'update_expansion', { id: cities.id, year: 2021 })).toMatchObject({ maxPlayers: 8, year: 2021 });
		const [found] = (await ok(client, 'search_games')).games;
		expect(found.expansions.map(({ name }: { name: string }) => name)).toEqual(['Cities', 'Leaders']);
		const logged = await ok(client, 'log_play', { gameId: created.id, expansionIds: [cities.id] });
		expect(logged.expansions).toEqual([{ id: cities.id, name: 'Cities' }]);
		expect(await ok(client, 'delete_expansion', { id: cities.id })).toEqual({ deleted: true, id: cities.id });
		expect((await ok(client, 'list_plays')).plays[0].expansions).toEqual([{ id: null, name: 'Cities' }]);
		expect((await call(client, 'update_game', { id: created.id, expansions: [] })).text).toContain('Unknown field: expansions');
	});

	it('come along with the import; a wrong one fails only its row', async () => {
		const client = await connect(fixture.a);
		place('Shelf');
		const { rows } = await ok(client, 'import_games', {
			dryRun: false,
			rows: [
				{ title: 'Catan', location: 'Shelf', expansions: [{ name: 'Seafarers' }] },
				{ title: 'Azul', location: 'Shelf', expansions: [{ name: 'A' }, { name: 'a' }] }
			]
		});
		expect(rows.map(({ status }: { status: string }) => status)).toEqual(['created', 'error']);
		expect((await ok(client, 'search_games')).games).toMatchObject([{ title: 'Catan', expansions: [{ name: 'Seafarers' }] }]);
	});
});

describe('Guests', () => {
	it('go in and out with a play, and the descriptions keep strangers off the list of players', async () => {
		const client = await connect(fixture.a);
		const target = game(place(), 'Azul');
		const logged = await ok(client, 'log_play', { gameId: target.id, guests: ['Jonas', 'Eva'] });
		expect(logged.guests).toMatchObject([{ name: 'Jonas' }, { name: 'Eva' }]);
		expect(await ok(client, 'list_players')).toEqual({ players: [], former: [] });
		expect((await ok(client, 'update_play', { id: logged.id, guests: ['Eva'] })).guests).toHaveLength(1);
		const { tools } = await client.listTools();
		for (const name of ['log_play', 'update_play']) {
			const { description } = tools.find((tool) => tool.name === name)!;
			expect(description, name).toMatch(/Everybody else belongs in guests[^]*newPlayers[^]*only if the user wants/);
		}
	});
});

describe('Categories', () => {
	it('lists them and asks to use existing ones first', async () => {
		const client = await connect(fixture.a);
		const created = await ok(client, 'create_game', { title: 'Azul', locationId: place(), categories: ['Tile-laying'] });
		expect(await ok(client, 'list_categories')).toEqual({
			categories: [{ id: expect.any(Number), name: 'Tile-laying', gameCount: 1 }]
		});
		expect((await ok(client, 'update_game', { id: created.id, categories: ['TILE-LAYING', 'Family'] })).categories).toEqual([
			'Tile-laying',
			'Family'
		]);
		expect((await ok(client, 'update_game', { id: created.id, tags: ['Portugal'] })).tags).toEqual(['Portugal']);
		expect((await ok(client, 'list_tags')).tags).toMatchObject([{ name: 'Portugal', gameCount: 1 }]);
		const { tools } = await client.listTools();
		for (const name of ['create_game', 'update_game', 'import_games']) {
			const { description } = tools.find((tool) => tool.name === name)!;
			expect(description, name).toMatch(/list_categories and list_tags first[^]*only if none of the existing ones fits/);
		}
	});
});

describe('Read-only access', () => {
	it.each(WRITING)('rejects %s with a readable message and changes nothing', async (name) => {
		const reader = await connect(fixture.a, true);
		const where = place();
		const target = game(where, 'Azul');
		const before = JSON.stringify(
			fixture.db.prepare('SELECT * FROM games ORDER BY id').all()
		);
		const result = await call(reader, name, { id: target.id, title: 'New', locationId: where, name: 'X', rows: [], ids: [], value: true, gameId: target.id });
		expect(result.isError).toBe(true);
		expect(result.text).toBe(
			`This key is read-only. The tool ${name} changes data and is therefore not available.`
		);
		expect(JSON.stringify(fixture.db.prepare('SELECT * FROM games ORDER BY id').all())).toBe(before);
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM plays').get()).toEqual({ n: 0 });
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM players').get()).toEqual({ n: 0 });
	});

	it('lets the reading tools work', async () => {
		const reader = await connect(fixture.a, true);
		game(place(), 'Azul');
		expect((await ok(reader, 'search_games')).total).toBe(1);
		expect((await ok(reader, 'check_connection')).canWrite).toBe(false);
	});

	it('reports a tool that does not exist differently', async () => {
		const reader = await connect(fixture.a, true);
		const result = await call(reader, 'no_such_tool');
		expect(result).toMatchObject({ isError: true, text: 'This tool doesn’t exist: no_such_tool.' });
	});
});

describe('Errors', () => {
	it('arrive as a tool result with isError and a readable message, never as a protocol error', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const missing = await call(client, 'get_game', { id: 999999 });
		expect(missing).toMatchObject({ isError: true, text: 'This game doesn’t exist.' });
		const invalid = await call(client, 'create_game', { title: '', locationId: where });
		expect(invalid).toMatchObject({ isError: true });
		expect(invalid.text).toBe('Enter a title. (Field: title)');
		const conflict = await call(client, 'create_location', { name: 'living room' });
		expect(conflict.isError).toBe(true);
		expect(conflict.text).toContain('There is already a location');
		const foreign = await call(client, 'create_game', { title: 'X', locationId: 999999 });
		expect(foreign).toMatchObject({ isError: true, text: 'This location doesn’t exist. (Field: locationId)' });
	});

	it('take a play with up to 999 people and name the limit beyond it', async () => {
		const client = await connect(fixture.a);
		const game = await call(client, 'create_game', { title: 'Werewolf', locationId: place() });
		const many = (n: number) => Array.from({ length: n }, (_, i) => `Guest ${i}`);
		const logged = await call(client, 'log_play', { gameId: game.json.id, newPlayers: ['Anna'], guests: many(998) });
		expect(logged.json.guests).toHaveLength(998);
		for (const [name, args] of [
			['log_play', { gameId: game.json.id, newPlayers: ['Anna'], guests: many(999) }],
			['log_play', { gameId: game.json.id, guests: many(1000) }],
			['update_play', { id: logged.json.id, guests: many(999) }]
		] as const) {
			const refused = await call(client, name, args);
			expect(refused.isError, name).toBe(true);
			expect(refused.text, name).toContain('A play can have at most 999 players.');
		}
	});

	it('take up to 999 players for games and expansions and name the limit beyond it', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const game = await call(client, 'create_game', { title: 'Crowd', locationId: where, minPlayers: 1, maxPlayers: 100 });
		expect(game.json).toMatchObject({ maxPlayers: 100 });
		const added = await call(client, 'add_expansion', { gameId: game.json.id, name: 'More', maxPlayers: 999 });
		expect(added.json).toMatchObject({ maxPlayers: 999 });
		expect((await call(client, 'search_games', { players: 100 })).json.games).toMatchObject([{ title: 'Crowd' }]);
		const message = 'The number of players must be a whole number from 1 to 999.';
		for (const count of [0, 1000]) {
			for (const [name, args] of [
				['update_game', { id: game.json.id, maxPlayers: count }],
				['update_expansion', { id: added.json.id, maxPlayers: count }]
			] as const) {
				const refused = await call(client, name, args);
				expect(refused.isError, name).toBe(true);
				expect(refused.text, name).toContain(message);
			}
		}
	});

	it('check arguments strictly and with our own messages', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const cases: [string, Record<string, unknown>, string][] = [
			['create_game', { title: 'A', locationId: where, unknown: 1 }, 'Unknown field: unknown.'],
			['create_game', { title: 'A', locationId: 'one' }, 'Choose a location.'],
			['get_game', {}, 'Choose a game.'],
			['get_game', { id: 1, extra: true }, 'Unknown field: extra.'],
			['update_game', { id: 'x' }, 'Choose a game.'],
			['search_games', { limit: 0 }, 'The limit must be a whole number from 1 to 500.'],
			['search_games', { limit: 501 }, 'The limit must be a whole number from 1 to 500.'],
			['search_games', { players: 'four' }, 'The number of players must be a whole number from 1 to 999.'],
			['import_games', { rows: 'many' }, 'The games must be given as a list.'],
			['import_games', { rows: [], dryRun: 'yes' }, 'dryRun must be true or false.'],
			['import_games', {}, 'The games must be given as a list.'],
			['create_location', {}, 'Enter a name.'],
			['log_play', { gameId: 1, playedOn: 'yesterday' }, 'The date must be a valid day in the format YYYY-MM-DD.'],
			['get_stats', { limit: 'many' }, 'The limit must be a whole number from 1 to 500.'],
			['list_locations', { x: 1 }, 'Unknown field: x.']
		];
		for (const [name, args, message] of cases) {
			const result = await call(client, name, args);
			expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
			expect(result.text, name).toContain(message);
			expect(result.text, name).not.toMatch(/Input validation|Invalid|expected/);
		}
	});

	it('report unexpected errors neutrally and log only the name', async () => {
		const client = await connect(fixture.a);
		class SqliteError extends Error {
			constructor(message: string) {
				super(message);
				this.name = 'SqliteError';
			}
		}
		vi.spyOn(fixture.db, 'prepare').mockImplementation(() => {
			throw new SqliteError('Secret: Anna, Azul');
		});
		const result = await call(client, 'list_locations');
		expect(result).toMatchObject({
			isError: true,
			text: 'Something went wrong. Please try again later.'
		});
		expect(error.mock.calls).toEqual([['mcp list_locations internal SqliteError']]);
		expect(JSON.stringify([...info.mock.calls, ...error.mock.calls])).not.toMatch(/Secret|Anna|Azul/);
	});

	it('log tool and result, never input or names', async () => {
		const client = await connect(fixture.a);
		place('SecretPlace');
		await call(client, 'list_locations');
		await call(client, 'get_game', { id: 4242 });
		await call(client, 'create_location', { name: 'SecretPlace' });
		await call(client, 'create_game', { title: '' });
		expect(info.mock.calls).toEqual([
			['mcp list_locations'],
			['mcp get_game not_found'],
			['mcp create_location conflict'],
			['mcp create_game invalid']
		]);
	});
});

describe('Accounts', () => {
	it('are kept apart: account b sees nothing of a and changes nothing', async () => {
		const where = place();
		const target = game(where, 'Azul');
		const a = await connect(fixture.a);
		const b = await connect(fixture.b);
		const play = await ok(a, 'log_play', { gameId: target.id, playedOn: '2026-01-01' });

		for (const [name, args] of [
			['get_game', { id: target.id }],
			['update_game', { id: target.id, note: 'other' }],
			['archive_game', { id: target.id }],
			['restore_game', { id: target.id, locationId: where }],
			['set_played_before', { ids: [target.id], value: true }],
			['log_play', { gameId: target.id }],
			['update_play', { id: play.id, note: 'other' }],
			['delete_play', { id: play.id }],
			['list_plays', { gameId: target.id }],
			['create_game', { title: 'Other', locationId: where }]
		] as [string, Record<string, unknown>][]) {
			const result = await call(b, name, args);
			expect(result.isError, name).toBe(true);
			expect(result.text, name).toMatch(/doesn’t exist/);
		}
		const lists = [
			await ok(b, 'search_games'),
			await ok(b, 'list_locations'),
			await ok(b, 'list_players'),
			await ok(b, 'list_plays'),
			await ok(b, 'get_stats')
		];
		expect(lists[0]).toEqual({ total: 0, games: [] });
		expect(lists[1]).toEqual({ locations: [] });
		expect(lists[2]).toEqual({ players: [], former: [] });
		expect(lists[3]).toEqual({ plays: [], total: 0 });
		expect(lists[4]).toMatchObject({ mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [] });

		const imported = await ok(b, 'import_games', {
			dryRun: false,
			rows: [{ title: 'Other', location: 'Living room' }]
		});
		expect(imported.rows.map((row: { status: string }) => row.status)).toEqual(['error']);
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toEqual({ n: 1 });
		expect((await ok(a, 'get_game', { id: target.id })).note).toBeNull();
	});
});

describe('Games', () => {
	it('search_games returns compact games with the total and knows all filters', async () => {
		const client = await connect(fixture.a);
		const living = place('Living room');
		const cellar = place('Cellar');
		const azul = game(living, 'Azul', {
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			maxMinutes: 45,
			complexity: 'medium',
			categories: ['Tile-laying'],
			note: 'Note',
			color: 2,
			motif: 'tiles',
			playedBefore: true,
			estimated: ['complexity', 'bestPlayers']
		});
		game(cellar, 'Catan', { minPlayers: 3, maxPlayers: 4, maxMinutes: 90, complexity: 'heavy' });

		const all = await ok(client, 'search_games');
		expect(all.total).toBe(2);
		expect(all.games).toEqual([
			{
				id: azul.id,
				title: 'Azul',
				locationId: living,
				locationIds: [living],
				tags: [],
				minPlayers: 2,
				maxPlayers: 4,
				bestPlayers: [3, 4],
				poorPlayers: [2],
				minMinutes: null,
				maxMinutes: 45,
				complexity: 'medium',
				weight: null,
				categories: ['Tile-laying'],
				mode: null,
				feel: [],
				minAge: null,
				setupMinutes: null,
				explainMinutes: null,
				expansions: [],
				motif: 'tiles',
				playedBefore: true
			},
			expect.objectContaining({ title: 'Catan', bestPlayers: [], poorPlayers: [] })
		]);
		const titles = async (args: Record<string, unknown>) =>
			(await ok(client, 'search_games', args)).games.map((g: { title: string }) => g.title);
		expect(await titles({ text: 'aZ' })).toEqual(['Azul']);
		expect(await titles({ locationId: cellar })).toEqual(['Catan']);
		expect(await titles({ players: 2 })).toEqual(['Azul']);
		// The lists are no filter: the recommendation does not change the selection.
		expect(await titles({ players: 3 })).toEqual(['Azul', 'Catan']);
		const rejected = await call(client, 'search_games', { bestPlayers: 3 });
		expect(rejected.isError).toBe(true);
		expect(await titles({ maxMinutes: 60 })).toEqual(['Azul']);
		expect(await titles({ complexity: 'heavy' })).toEqual(['Catan']);
		expect(await titles({ category: 'tile-laying' })).toEqual(['Azul']);
		expect(await titles({ archived: true })).toEqual([]);
	});

	it('search_games limits the list (200 by default, at most 500) and gives the total', async () => {
		const client = await connect(fixture.a);
		const where = place();
		fixture.db.transaction(() => {
			for (let i = 0; i < 520; i++) game(where, `Game ${String(i).padStart(3, '0')}`);
		})();

		const standard = await ok(client, 'search_games');
		expect(standard.total).toBe(520);
		expect(standard.games).toHaveLength(200);
		expect(standard.games[0].title).toBe('Game 000');
		const few = await ok(client, 'search_games', { limit: 3 });
		expect([few.total, few.games.length]).toEqual([520, 3]);
		const most = await ok(client, 'search_games', { limit: 500 });
		expect([most.total, most.games.length]).toEqual([520, 500]);
		const filtered = await ok(client, 'search_games', { text: 'Game 51', limit: 5 });
		expect([filtered.total, filtered.games.length]).toEqual([10, 5]);
	});

	it('search_games says when titles are only similar, and limit keeps the best ones', async () => {
		const client = await connect(fixture.a);
		const where = place();
		for (const title of ['A Wingspan Guide', 'Wingspan', 'Wingspan: Europe', 'Azul']) game(where, title);

		const found = await ok(client, 'search_games', { text: 'Wingpsan', limit: 1 });
		expect(found).toMatchObject({ onlySimilar: true, total: 3, games: [{ title: 'Wingspan' }] });
		expect(found.games).toHaveLength(1);
		expect(await ok(client, 'search_games', { text: 'wingspan', limit: 2 })).toMatchObject({ onlySimilar: false, total: 3 });
		expect(await ok(client, 'search_games', { text: 'Terraforming' })).toEqual({ onlySimilar: false, total: 0, games: [] });
		// Without a text there is nothing to be similar to.
		expect(await ok(client, 'search_games')).not.toHaveProperty('onlySimilar');
		expect(await ok(await connect(fixture.b), 'search_games', { text: 'Wingpsan' })).toMatchObject({ total: 0 });
	});

	it('warns an AI against changing a game that is only similar', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const text = (name: string) => tools.find((tool) => tool.name === name)!.description!;
		expect(text('search_games')).toMatch(/onlySimilar[^]*best match first[^]*not[^]*change[^]*ask the user/);
		for (const name of ['update_game', 'add_expansion', 'archive_game', 'restore_game', 'set_played_before', 'log_play', 'update_play']) {
			expect(text(name), name).toMatch(/onlySimilar[^]*make sure/);
		}
	});

	it('stores the motif when creating, changing and importing, empties it with null and names the allowed ones in errors', async () => {
		const client = await connect(fixture.a);
		const locationId = place('Shelf');
		const created = await ok(client, 'create_game', { title: 'Quacksalber', locationId, motif: 'cauldron' });
		expect(created.motif).toBe('cauldron');
		expect((await ok(client, 'get_game', { id: created.id })).motif).toBe('cauldron');
		expect((await ok(client, 'search_games')).games[0].motif).toBe('cauldron');
		expect((await ok(client, 'update_game', { id: created.id, motif: 'moon' })).motif).toBe('moon');
		expect((await ok(client, 'update_game', { id: created.id, motif: null })).motif).toBeNull();
		const imported = await ok(client, 'import_games', {
			dryRun: false,
			rows: [{ title: 'Azul', location: 'Shelf', motif: 'tiles' }]
		});
		expect((await ok(client, 'get_game', { id: imported.rows[0].gameId })).motif).toBe('tiles');
		const rejected = await call(client, 'update_game', { id: created.id, motif: 'dragon' });
		expect(rejected.isError).toBe(true);
		expect(rejected.text).toMatch(/mountains[^]*train[^]*Field: motif/);
	});

	it('get_game returns the whole game with both lists of recommended player counts', async () => {
		const client = await connect(fixture.a);
		const target = game(place(), 'Azul', {
			minPlayers: 2,
			maxPlayers: 5,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			note: 'My note',
			estimated: ['bestPlayers']
		});
		const read = await ok(client, 'get_game', { id: target.id });
		// A game’s own picture appears only as yes or no, never with its identifier.
		const { imageId, ...shown } = target;
		expect(read).toEqual({ ...shown, hasImage: false });
		expect(Object.keys(read).sort()).toEqual(
			['locationIds', 'tags', 'archivedAt', 'bestPlayers', 'color', 'complexity', 'estimated', 'hasImage', 'id', 'locationId', 'maxMinutes', 'maxPlayers', 'minMinutes', 'minPlayers', 'motif', 'note', 'playedBefore', 'poorPlayers', 'categories', 'title', 'bggRatedOn', 'bggRating', 'bggUrl', 'description', 'edition', 'expansions', 'explainMinutes', 'explainerIds', 'feel', 'minAge', 'mode', 'rulesUrl', 'setupMinutes', 'weight', 'year'].sort()
		);
		expect(read).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers'], note: 'My note' });
	});

	it('for every tool that returns a game says only whether it has a picture, never the identifier', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const withImage = game(where, 'With picture');
		const id = 'abcdef0123456789abcdef0123456789';
		fixture.db.prepare('UPDATE games SET image_id = ? WHERE id = ?').run(id, withImage.id);
		const plain = game(where, 'Without picture');
		const results = [
			await ok(client, 'get_game', { id: withImage.id }),
			await ok(client, 'update_game', { id: withImage.id, note: 'x' }),
			await ok(client, 'archive_game', { id: withImage.id }),
			await ok(client, 'restore_game', { id: withImage.id }),
			await ok(client, 'create_game', { title: 'New', locationId: where })
		];
		for (const result of results) expect(Object.keys(result)).not.toContain('imageId');
		expect(results.map((result) => result.hasImage)).toEqual([true, true, true, true, false]);
		expect(JSON.stringify(results)).not.toContain(id);
		expect((await ok(client, 'get_game', { id: plain.id })).hasImage).toBe(false);
	});

	it('creates games with both lists, changes them and confirms them with estimated', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const created = await ok(client, 'create_game', {
			title: 'Azul',
			locationId: where,
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [4, 3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers']
		});
		expect(created).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers', 'poorPlayers'] });
		const changed = await ok(client, 'update_game', { id: created.id, poorPlayers: [] });
		expect(changed).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [], estimated: ['bestPlayers'] });
		const confirmed = await ok(client, 'update_game', { id: created.id, estimated: [] });
		expect(confirmed).toMatchObject({ bestPlayers: [3, 4], estimated: [] });
	});

	it('reports lists that do not fit together, with the field', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const both = await call(client, 'create_game', { title: 'A', locationId: where, bestPlayers: [3], poorPlayers: [3] });
		expect(both).toMatchObject({ isError: true });
		expect(both.text).toContain('3 is in both');
		expect(both.text).toContain('(Field: poorPlayers)');
		const outside = await call(client, 'create_game', { title: 'B', locationId: where, maxPlayers: 4, poorPlayers: [5] });
		expect(outside.text).toContain('at most 4');
		expect(outside.text).toContain('(Field: poorPlayers)');
		const target = game(where, 'C', { minPlayers: 2, maxPlayers: 6, bestPlayers: [5] });
		const narrowed = await call(client, 'update_game', { id: target.id, maxPlayers: 4 });
		expect(narrowed.text).toContain('(Field: maxPlayers)');
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toEqual({ n: 1 });
	});

	it('creates, changes, moves, archives and restores games', async () => {
		const client = await connect(fixture.a);
		const first = place('Shelf');
		const second = place('Cellar');
		const created = await ok(client, 'create_game', {
			title: ' Azul ',
			locationId: first,
			minPlayers: 2,
			maxPlayers: 4,
			complexity: 'medium',
			categories: ['Tile-laying'],
			estimated: ['complexity', 'categories']
		});
		expect(created).toMatchObject({ title: 'Azul', locationId: first, estimated: ['complexity', 'categories'] });

		// Move and confirm an estimate: if the request changes no field that can be estimated, estimated replaces the list.
		const moved = await ok(client, 'update_game', { id: created.id, locationId: second, estimated: ['categories'] });
		expect(moved).toMatchObject({ locationId: second, estimated: ['categories'] });
		// If it changes a field that can be estimated, estimated applies only to that; the mark on categories stays.
		const changed = await ok(client, 'update_game', { id: created.id, maxPlayers: 5, estimated: ['maxPlayers'] });
		expect(changed).toMatchObject({ maxPlayers: 5, estimated: ['maxPlayers', 'categories'] });

		// Archiving keeps the location; if none is given, the game returns there.
		const archived = await ok(client, 'archive_game', { id: created.id });
		expect(archived).toMatchObject({ locationId: second });
		expect(archived.archivedAt).toEqual(expect.any(String));
		expect((await ok(client, 'search_games')).total).toBe(0);
		expect((await ok(client, 'search_games', { archived: true, locationId: second })).total).toBe(1);
		const back = await ok(client, 'restore_game', { id: created.id });
		expect(back).toMatchObject({ locationId: second, archivedAt: null });

		// With a location it moves there when restored.
		await ok(client, 'archive_game', { id: created.id });
		const restored = await ok(client, 'restore_game', { id: created.id, locationId: first });
		expect(restored).toMatchObject({ locationId: first, archivedAt: null });

		// Only deleting the location empties it; then one is required for restoring.
		await ok(client, 'archive_game', { id: created.id });
		deleteLocation(fixture.db, fixture.a, first);
		expect(await ok(client, 'get_game', { id: created.id })).toMatchObject({ locationId: null });
		const noPlace = await call(client, 'restore_game', { id: created.id });
		expect(noPlace).toMatchObject({ isError: true });
		expect(noPlace.text).toContain('Choose a location');
		const again = await ok(client, 'restore_game', { id: created.id, locationId: second });
		expect(again).toMatchObject({ locationId: second, archivedAt: null });
	});

	it('set_played_before changes several games or none', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const one = game(where, 'One');
		const two = game(where, 'Two');
		expect(await ok(client, 'set_played_before', { ids: [one.id, two.id], value: true })).toEqual({ updated: 2 });
		const broken = await call(client, 'set_played_before', { ids: [one.id, 999999], value: null });
		expect(broken).toMatchObject({ isError: true });
		expect((await ok(client, 'get_game', { id: one.id })).playedBefore).toBe(true);
	});
});

describe('Bulk import', () => {
	const rows = [
		{ title: 'Azul', location: 'Living room', minPlayers: 2, bestPlayers: [3], poorPlayers: [2], estimated: ['minPlayers', 'bestPlayers'] },
		{ title: 'Catan', location: 'living room' },
		{ title: '', location: 'Living room' },
		{ title: 'Nowhere', location: 'Cellar' }
	];

	it('runs as a dry run if nothing is given and creates nothing', async () => {
		const client = await connect(fixture.a);
		place('Living room');
		const result = await ok(client, 'import_games', { rows });
		expect(result.dryRun).toBe(true);
		expect(result.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'error']);
		expect(result.rows[0]).not.toHaveProperty('gameId');
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toEqual({ n: 0 });
		expect((await ok(client, 'import_games', { rows, dryRun: true })).dryRun).toBe(true);
	});

	it('creates with dryRun: false and reports row errors, duplicates and other locations per row', async () => {
		const client = await connect(fixture.a);
		place('Living room');
		place('Cellar');
		const result = await ok(client, 'import_games', { rows, dryRun: false });
		expect(result.dryRun).toBe(false);
		expect(result.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'created']);
		const games = fixture.db.prepare('SELECT title, estimated, best_players, poor_players FROM games ORDER BY id').all();
		expect(games).toEqual([
			{ title: 'Azul', estimated: '["minPlayers","bestPlayers"]', best_players: '[3]', poor_players: '[2]' },
			{ title: 'Catan', estimated: '[]', best_players: '[]', poor_players: '[]' },
			{ title: 'Nowhere', estimated: '[]', best_players: '[]', poor_players: '[]' }
		]);
		const again = await ok(client, 'import_games', {
			dryRun: false,
			rows: [{ title: 'Azul', location: 'Living room' }, { title: 'Azul', location: 'Cellar' }]
		});
		expect(again.rows.map((row: { status: string }) => row.status)).toEqual(['duplicate', 'created_elsewhere']);
	});

	it('does not accept more than 200 rows and checks rows one by one instead of rejecting the whole call', async () => {
		const client = await connect(fixture.a);
		place('Living room');
		const tooMany = await call(client, 'import_games', {
			rows: Array.from({ length: 201 }, () => ({ title: 'A', location: 'Living room' }))
		});
		expect(tooMany).toMatchObject({ isError: true });
		expect(tooMany.text).toContain('at most 200');
		const mixed = await ok(client, 'import_games', { rows: [{ title: 'Good', location: 'Living room' }, 'broken', { title: 'X', foo: 1 }] });
		expect(mixed.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'error', 'error']);
	});
});

describe('Locations, players, plays and statistics', () => {
	it('creates locations and players and lists them', async () => {
		const client = await connect(fixture.a);
		const shelf = await ok(client, 'create_location', { name: ' Shelf ' });
		expect(shelf).toEqual({ id: expect.any(Number), name: 'Shelf', isMain: true, gameCount: 0 });
		expect(await ok(client, 'list_locations')).toEqual({ locations: [shelf] });
		const zoe = await ok(client, 'create_player', { name: 'Zoe' });
		expect(zoe).toEqual({ id: expect.any(Number), name: 'Zoe' });
		expect(await ok(client, 'list_players')).toEqual({ players: [zoe], former: [] });
		expect((await call(client, 'create_player', { name: 'zoe' })).isError).toBe(true);
	});

	it('logs plays (repeatably), lists, changes and deletes them', async () => {
		const client = await connect(fixture.a);
		const where = place('Shelf');
		const target = game(where, 'Azul');
		const created = await ok(client, 'log_play', {
			gameId: target.id,
			playedOn: '2026-03-01',
			newPlayers: ['Mia'],
			note: 'Close',
			requestId: 'request-0001'
		});
		expect(created).toMatchObject({
			game: { id: target.id, title: 'Azul' },
			playedOn: '2026-03-01',
			locationId: where,
			locationName: 'Shelf',
			players: [{ id: expect.any(Number), name: 'Mia' }],
			note: 'Close'
		});
		const again = await ok(client, 'log_play', { gameId: target.id, requestId: 'request-0001' });
		expect(again.id).toBe(created.id);
		expect((await ok(client, 'list_plays', { gameId: target.id })).plays).toHaveLength(1);
		await ok(client, 'log_play', { gameId: target.id, playedOn: '2026-02-01' });
		expect((await ok(client, 'list_plays', { from: '2026-02-15' })).plays).toHaveLength(1);
		expect((await ok(client, 'list_plays', { limit: 1 })).plays).toHaveLength(1);
		// total counts all plays that match the filters, even if limit shortens the list.
		const cut = await ok(client, 'list_plays', { limit: 1 });
		expect([cut.plays.length, cut.total]).toEqual([1, 2]);
		const filtered = await ok(client, 'list_plays', { from: '2026-02-15', limit: 1 });
		expect([filtered.plays.length, filtered.total]).toEqual([1, 1]);
		expect((await ok(client, 'list_plays')).total).toBe(2);

		// Without locationId the place of the play stays, with null it disappears together with its name.
		const kept = await ok(client, 'update_play', { id: created.id, note: null });
		expect(kept).toMatchObject({ note: null, locationId: where, locationName: 'Shelf' });
		const cleared = await ok(client, 'update_play', { id: created.id, locationId: null });
		expect(cleared).toMatchObject({ locationId: null, locationName: null });
		const players = await ok(client, 'update_play', { id: created.id, playerIds: [] });
		expect(players.players).toEqual([]);

		expect(await ok(client, 'delete_play', { id: created.id })).toEqual({ deleted: true, id: created.id });
		expect((await call(client, 'delete_play', { id: created.id })).text).toBe('This play doesn’t exist.');
		expect((await ok(client, 'list_plays')).plays).toHaveLength(1);
	});

	it('note, change and remove how a play went, and explain what does not work', async () => {
		const client = await connect(fixture.a);
		const target = game(place(), 'Azul');
		const { id, ...logged } = await ok(client, 'log_play', { gameId: target.id, outcome: 'didnt_fit', outcomeReasons: ['too_many_players'] });
		expect(logged).toMatchObject({ outcome: 'didnt_fit', outcomeReasons: ['too_many_players'] });
		expect((await ok(client, 'list_plays')).plays).toMatchObject([{ id, outcome: 'didnt_fit', outcomeReasons: ['too_many_players'] }]);
		expect(await ok(client, 'update_play', { id, outcome: 'okay' })).toMatchObject({ outcome: 'okay', outcomeReasons: [] });
		expect((await call(client, 'update_play', { id, outcomeReasons: ['too_long'] })).text).toContain('Reasons only go with');
		expect((await call(client, 'update_play', { id, outcome: 'bad' })).text).toContain('great, okay, didnt_fit');
		expect((await call(client, 'update_play', { id, outcomeReasons: ['boring'] })).text).toContain('wrong_group');
		expect(await ok(client, 'update_play', { id, outcome: null })).toMatchObject({ outcome: null, outcomeReasons: [] });
		expect(await ok(client, 'log_play', { gameId: target.id })).toMatchObject({ outcome: null, outcomeReasons: [] });
		// Not even the details of a game or the statistics turn it into a verdict.
		expect(JSON.stringify([await ok(client, 'get_game', { id: target.id }), await ok(client, 'get_stats')])).not.toContain('outcome');
	});

	it('a guest who becomes a player through update_play is one person with one win', async () => {
		const client = await connect(fixture.a);
		const home = createLocation(fixture.db, fixture.a, 'Guest house');
		const game = createGame(fixture.db, fixture.a, { title: 'Splendor', locationId: home });
		const { id } = await ok(client, 'log_play', { gameId: game.id, guests: ['Jonas'], winners: ['Jonas'] });
		const once = { players: [{ name: 'Jonas' }], guests: [], winners: ['Jonas'] };
		expect(await ok(client, 'update_play', { id, newPlayers: ['Jonas'] })).toMatchObject(once);
		expect((await ok(client, 'list_plays', { gameId: game.id })).plays).toMatchObject([once]);
	});

	it('note who won, only people of the play, and a cooperative game together', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const azul = game(where, 'Azul');
		const pandemic = game(where, 'Pandemic', { mode: 'cooperative' });
		const { id, ...logged } = await ok(client, 'log_play', { gameId: azul.id, newPlayers: ['Anna', 'Ben'], guests: ['Jonas'], winners: ['Anna', 'Jonas'] });
		expect(logged).toMatchObject({ winners: ['Anna', 'Jonas'], won: null });
		expect((await ok(client, 'list_plays')).plays).toMatchObject([{ id, winners: ['Anna', 'Jonas'], won: null }]);
		expect((await call(client, 'update_play', { id, winners: ['Eva'] })).text).toContain('“Eva” is not in this play');
		expect((await call(client, 'update_play', { id, won: true })).text).toContain('Only a cooperative game');
		expect((await call(client, 'log_play', { gameId: pandemic.id, guests: ['Eva'], winners: ['Eva'] })).text).toContain('(Field: winners)');
		expect(await ok(client, 'update_play', { id, guests: [] })).toMatchObject({ winners: ['Anna'] });
		const anna = logged.players[0];
		expect(await ok(client, 'log_play', { gameId: pandemic.id, playerIds: [anna.id], won: false })).toMatchObject({ winners: [], won: false });
		const stats = await ok(client, 'get_stats');
		expect(stats.wins).toEqual([
			{ player: anna, won: 1, plays: 2 },
			{ player: logged.players[1], won: 0, plays: 1 }
		]);
		expect(stats.totals.wins).toBe(2);
		expect((await ok(client, 'get_stats', { limit: 1 })).wins).toHaveLength(1);

		const { tools } = await client.listTools();
		const text = (name: string) => tools.find((tool) => tool.name === name)!.description;
		for (const name of ['log_play', 'update_play']) {
			expect(text(name), name).toMatch(/winners[^]*cooperative[^]*won[^]*winners and won only if the user told you/);
		}
		expect(text('list_plays')).toMatch(/won is null[^]*not recorded/);
		expect(text('get_stats')).toContain('wins');
	});

	it('list_plays shortens as stated and gives in total the number of all matching plays', async () => {
		const client = await connect(fixture.a);
		const target = game(place(), 'Azul');
		const now = new Date('2026-12-18T12:00:00Z');
		fixture.db.transaction(() => {
			for (let i = 0; i < 120; i++) createPlay(fixture.db, fixture.a, { gameId: target.id, playedOn: '2026-12-01' }, now);
		})();
		const standard = await ok(client, 'list_plays');
		expect([standard.plays.length, standard.total]).toEqual([100, 120]);
		const few = await ok(client, 'list_plays', { limit: 5 });
		expect([few.plays.length, few.total]).toEqual([5, 120]);
		const all = await ok(client, 'list_plays', { limit: 500 });
		expect([all.plays.length, all.total]).toEqual([120, 120]);
		expect((await ok(client, 'list_plays', { from: '2026-12-02' }))).toEqual({ plays: [], total: 0 });
	});

	it('get_stats returns all lists with totals and brief games', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const played = game(where, 'Played', { note: 'not in the statistics', color: 3 });
		const never = game(where, 'Never', { playedBefore: false });
		const unknown = game(where, 'Unknown');
		await ok(client, 'log_play', { gameId: played.id, playedOn: '2026-01-01' });
		await ok(client, 'log_play', { gameId: played.id, playedOn: '2026-01-02' });

		const stats = await ok(client, 'get_stats');
		expect(Object.keys(stats).sort()).toEqual(['longestAgo', 'mostPlayed', 'neverPlayed', 'noPlayYet', 'today', 'totals', 'wins']);
		expect(stats.totals).toEqual({ mostPlayed: 1, longestAgo: 1, neverPlayed: 1, noPlayYet: 1, wins: 0 });
		const brief = (g: { id: number; title: string }) => ({ id: g.id, title: g.title, locationId: where });
		expect(stats.mostPlayed).toEqual([{ game: brief(played), count: 2, rank: 1 }]);
		expect(stats.longestAgo).toEqual([{ game: brief(played), lastPlayed: '2026-01-02', days: expect.any(Number), rank: 1 }]);
		expect(stats.neverPlayed).toEqual([brief(never)]);
		expect(stats.noPlayYet).toEqual([brief(unknown)]);
	});

	it('get_stats limits every list (200 by default) and gives the totals', async () => {
		const client = await connect(fixture.a);
		const where = place();
		fixture.db.transaction(() => {
			for (let i = 0; i < 230; i++) game(where, `Game ${String(i).padStart(3, '0')}`);
		})();
		const stats = await ok(client, 'get_stats');
		expect(stats.totals.noPlayYet).toBe(230);
		expect(stats.noPlayYet).toHaveLength(200);
		const few = await ok(client, 'get_stats', { limit: 2 });
		expect(few.noPlayYet).toHaveLength(2);
		expect(few.totals.noPlayYet).toBe(230);
	});
});

describe('check_connection', () => {
	it('reports whether writing is allowed', async () => {
		expect(await ok(await connect(fixture.a), 'check_connection')).toEqual({ ok: true, canWrite: true });
		expect(await ok(await connect(fixture.a, true), 'check_connection')).toEqual({
			ok: true,
			canWrite: false
		});
	});
});
