// Two accounts and every way into the app. Ben, who has little, must neither see nor change nor even notice
// anything of Anna, who has everything the app can store.
//
// The test finds the ways in by itself: pages, form actions and endpoints from the files under `src/routes`,
// tools from `tools/list`. If you add one, it fails until the new one is in the lists below:
//
// - READS: whatever shows data and can be called without somebody else’s id.
// - FOREIGN: every id that can be given, in the address or in the input, once as one of Anna’s.
// - NAMES: whatever takes a name. The same name in another account must not matter.
// - EXCEPTIONS: the few that have nothing to do with accounts, with the reason.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	action,
	belongings,
	http,
	idFields,
	offered,
	page,
	rest,
	startApp,
	tool,
	visitor,
	type App,
	type Call,
	type Form,
	type Id,
	type Visitor
} from '../support/isolation';
import { picture } from '../support/pictures';

/** Is in every text Anna stores. Ben only ever writes it in lower case, so it can only come from her. */
const MARK = 'Zebrafalcon';

/** The records of an account that can be named by id, plus its names. */
interface Ids {
	location: Id;
	game: Id;
	expansion: Id;
	player: Id;
	play: Id;
	category: Id;
	tag: Id;
	key: Id;
	/** Identifier of a picture, part of its address. */
	image: Id;
	/** Name of a player and of a location. */
	name: string;
}

const RECORDS = ['location', 'game', 'expansion', 'player', 'play', 'category', 'tag', 'key', 'image', 'name'] as const;

/** What nobody has. The answer to one of Anna’s ids has to be the same as to these. */
const NOTHING: Ids = {
	location: 900001,
	game: 900002,
	expansion: 900003,
	player: 900004,
	play: 900005,
	category: 900006,
	tag: 900007,
	key: 900008,
	image: '0'.repeat(32),
	name: 'somebody unheard of'
};

const LIST = '/(app)/games/(list)';
const GAME = '/(app)/games/[id]';
const EXPANSION = `${GAME}/expansions/[expansion]`;
const MORE = '/(app)/more';

const READS = (mine: Ids): Call[] => [
	page('/(app)/diary'),
	page('/(app)/diary/[id]', { id: mine.play }),
	page('/(app)/diary/new'),
	page(LIST),
	page(`${LIST}/[id]`, { id: mine.game }),
	page(`${GAME}/edit`, { id: mine.game }),
	page(`${GAME}/expansions/new`, { id: mine.game }),
	page(EXPANSION, { id: mine.game, expansion: mine.expansion }),
	page('/(app)/games/new'),
	page(MORE),
	page(`${MORE}/access`),
	page(`${MORE}/archive`),
	page(`${MORE}/categories`),
	page(`${MORE}/locations`),
	page(`${MORE}/players`),
	page(`${MORE}/tags`),
	page('/(app)/stats'),
	http('GET', `${MORE}/export/file`),
	rest('GET', '/categories'),
	rest('GET', '/games'),
	rest('GET', '/games', {}, undefined, { archived: true }),
	rest('GET', '/games', {}, undefined, { text: MARK.toLowerCase() }),
	rest('GET', '/games', {}, undefined, { category: `${MARK} category`.toLowerCase() }),
	rest('GET', '/games', {}, undefined, { tag: `${MARK} tag`.toLowerCase() }),
	rest('GET', '/games/[id]', { id: mine.game }),
	rest('GET', '/locations'),
	rest('GET', '/players'),
	rest('GET', '/plays'),
	rest('GET', '/statistics'),
	rest('GET', '/tags'),
	tool('search_games'),
	tool('search_games', { archived: true }),
	tool('search_games', { text: MARK.toLowerCase() }),
	tool('get_game', { id: mine.game }),
	tool('list_locations'),
	tool('list_categories'),
	tool('list_tags'),
	tool('list_players'),
	tool('list_plays'),
	tool('get_stats')
];

/** Show nothing personal, not even to Anna; otherwise they are treated like READS. */
const IMPERSONAL: Call[] = [
	page(`${MORE}/about`),
	page(`${MORE}/export`),
	tool('check_connection'),
	http('GET', '/'),
	http('GET', '/healthz'),
	http('GET', '/.well-known/oauth-protected-resource/[...path]', { path: 'mcp' }),
	http('OPTIONS', '/.well-known/oauth-protected-resource/[...path]', { path: 'mcp' }),
	// Only POST does anything there; the tools go through it.
	http('GET', '/mcp'),
	http('DELETE', '/mcp')
];

const EXCEPTIONS: Record<string, string> = {
	'GET /auth/login': 'Only leads to the sign-in service; no account is known yet (login-route.test.ts).',
	'GET /auth/callback': 'The sign-in service decides which account it is (oidc.test.ts, tests/e2e/login.spec.ts).'
};

/** The same details for REST and MCP: everything about a game that refers to other records. */
const gameLinks = (theirs: Ids, mine: Ids) => [
	{ locationId: theirs.location },
	{ locationIds: [mine.location, theirs.location] },
	{ explainerIds: [mine.player, theirs.player] }
];

const playLinks = (theirs: Ids, mine: Ids): Form[] => [
	{ gameId: theirs.game },
	{ gameId: theirs.game, expansionIds: [theirs.expansion] },
	{ locationId: theirs.location },
	{ playerIds: [mine.player, theirs.player] },
	{ expansionIds: [mine.expansion, theirs.expansion] },
	{ winners: [theirs.name] }
];

const playForm = (mine: Ids, change: Form = {}): Form => ({
	gameId: mine.game,
	playedOn: '2026-02-01',
	locationId: mine.location,
	...change
});

/** `theirs` are Anna’s ids or NOTHING, `mine` Ben’s. Each of these is refused as if the record did not exist. */
const FOREIGN = (theirs: Ids, mine: Ids, image: Uint8Array): Call[] => {
	const row = { title: 'New', location: 'Ben’s shelf' };
	const labels = (route: string, their: Id, own: Id) => [
		action(route, 'rename', {}, { id: their, name: 'Taken' }),
		action(route, 'merge', {}, { id: their, targetId: own }),
		action(route, 'merge', {}, { id: own, targetId: their }),
		action(route, 'delete', {}, { id: their })
	];
	return [
		// Pages and pictures
		page('/(app)/diary/[id]', { id: theirs.play }),
		page('/(app)/diary/new', {}, { game: theirs.game }),
		page(`${LIST}/[id]`, { id: theirs.game }),
		page(`${GAME}/edit`, { id: theirs.game }),
		page(`${GAME}/expansions/new`, { id: theirs.game }),
		page(EXPANSION, { id: theirs.game, expansion: theirs.expansion }),
		page(EXPANSION, { id: mine.game, expansion: theirs.expansion }),
		page(EXPANSION, { id: theirs.game, expansion: mine.expansion }),
		http('GET', `${GAME}/image`, { id: theirs.game }, { query: { v: theirs.image } }),
		http('GET', `${GAME}/image`, { id: theirs.game }, { query: { v: theirs.image, size: 'small' } }),
		http('GET', `${GAME}/image`, { id: mine.game }, { query: { v: theirs.image } }),
		http('POST', `${GAME}/image`, { id: theirs.game }, { bytes: image }),
		http('DELETE', `${GAME}/image`, { id: theirs.game }),

		// Forms
		action('/(app)/diary/[id]', 'save', { id: theirs.play }, playForm(mine)),
		action('/(app)/diary/[id]', 'delete', { id: theirs.play }),
		...playLinks(theirs, mine).flatMap((links) => [
			action('/(app)/diary/[id]', 'save', { id: mine.play }, playForm(mine, links)),
			action('/(app)/diary/new', 'default', {}, playForm(mine, links))
		]),
		action(`${LIST}/[id]`, 'move', { id: theirs.game }, { add: mine.location }),
		action(`${LIST}/[id]`, 'move', { id: mine.game }, { add: theirs.location }),
		action(`${LIST}/[id]`, 'confirm', { id: theirs.game }, { field: 'minPlayers' }),
		action(`${LIST}/[id]`, 'archive', { id: theirs.game }),
		action(`${LIST}/[id]`, 'delete', { id: theirs.game }),
		action(`${GAME}/edit`, 'default', { id: theirs.game }, { title: 'Taken' }),
		action(`${GAME}/edit`, 'default', { id: mine.game }, { title: 'New', locations: '1', locationIds: theirs.location }),
		action(`${GAME}/expansions/new`, 'default', { id: theirs.game }, { name: 'New' }),
		...[
			{ id: theirs.game, expansion: theirs.expansion },
			{ id: mine.game, expansion: theirs.expansion },
			{ id: theirs.game, expansion: mine.expansion }
		].flatMap((params) => [
			action(EXPANSION, 'save', params, { name: 'Taken' }),
			action(EXPANSION, 'delete', params)
		]),
		action('/(app)/games/new', 'default', {}, { title: 'New', locations: '1', locationIds: [mine.location, theirs.location] }),
		action(`${MORE}/access`, 'rotate', {}, { id: theirs.key, lifetime: 'custom', until: '2999-12-31' }),
		action(`${MORE}/access`, 'revoke', {}, { id: theirs.key }),
		action(`${MORE}/archive`, 'restore', {}, { id: theirs.game }),
		action(`${MORE}/archive`, 'restore', {}, { id: mine.game, locationId: theirs.location }),
		action(`${MORE}/archive`, 'delete', {}, { id: theirs.game }),
		...labels(`${MORE}/categories`, theirs.category, mine.category),
		...labels(`${MORE}/tags`, theirs.tag, mine.tag),
		action(`${MORE}/locations`, 'rename', {}, { id: theirs.location, name: 'Taken' }),
		action(`${MORE}/locations`, 'main', {}, { id: theirs.location }),
		action(`${MORE}/locations`, 'delete', {}, { id: theirs.location }),
		action(`${MORE}/players`, 'rename', {}, { id: theirs.player, name: 'Taken' }),
		action(`${MORE}/players`, 'retire', {}, { id: theirs.player }),
		action(`${MORE}/players`, 'restore', {}, { id: theirs.player }),
		action(`${MORE}/players`, 'delete', {}, { id: theirs.player }),
		action('/(app)/stats', 'mark', {}, { game: [mine.game, theirs.game], played: 'yes' }),

		// REST
		rest('GET', '/games', {}, undefined, { locationId: theirs.location }),
		rest('GET', '/games/[id]', { id: theirs.game }),
		rest('PATCH', '/games/[id]', { id: theirs.game }, { title: 'Taken' }),
		rest('POST', '/games/[id]/archive', { id: theirs.game }),
		rest('POST', '/games/[id]/restore', { id: theirs.game }),
		rest('POST', '/games/[id]/restore', { id: mine.game }, { locationId: theirs.location }),
		rest('POST', '/games/[id]/expansions', { id: theirs.game }, { name: 'New' }),
		rest('POST', '/games/played-before', {}, { ids: [mine.game, theirs.game], value: true }),
		rest('PATCH', '/expansions/[id]', { id: theirs.expansion }, { name: 'Taken' }),
		rest('DELETE', '/expansions/[id]', { id: theirs.expansion }),
		rest('GET', '/plays', {}, undefined, { gameId: theirs.game }),
		rest('PATCH', '/plays/[id]', { id: theirs.play }, { note: 'Taken' }),
		rest('DELETE', '/plays/[id]', { id: theirs.play }),
		rest('POST', '/games/import', {}, { dryRun: false, rows: [{ ...row, explainerIds: [theirs.player] }] }),
		rest('POST', '/games/import', {}, { dryRun: false, rows: [{ ...row, location: theirs.name }] }),

		// MCP
		tool('search_games', { locationId: theirs.location }),
		tool('get_game', { id: theirs.game }),
		tool('update_game', { id: theirs.game, title: 'Taken' }),
		tool('add_expansion', { gameId: theirs.game, name: 'New' }),
		tool('update_expansion', { id: theirs.expansion, name: 'Taken' }),
		tool('delete_expansion', { id: theirs.expansion }),
		tool('archive_game', { id: theirs.game }),
		tool('restore_game', { id: theirs.game }),
		tool('restore_game', { id: mine.game, locationId: theirs.location }),
		tool('set_played_before', { ids: [mine.game, theirs.game], value: true }),
		tool('import_games', { dryRun: false, rows: [{ ...row, explainerIds: [theirs.player] }] }),
		tool('import_games', { dryRun: false, rows: [{ ...row, location: theirs.name }] }),
		tool('list_plays', { gameId: theirs.game }),
		tool('update_play', { id: theirs.play, note: 'Taken' }),
		tool('delete_play', { id: theirs.play }),

		// References in the input of REST and MCP
		...gameLinks(theirs, mine).flatMap((links) => {
			const game = { title: 'New', ...('locationId' in links || 'locationIds' in links ? {} : { locationId: mine.location }), ...links };
			return [
				rest('POST', '/games', {}, game),
				rest('PATCH', '/games/[id]', { id: mine.game }, links),
				tool('create_game', game),
				tool('update_game', { id: mine.game, ...links })
			];
		}),
		...playLinks(theirs, mine).flatMap((links) => [
			rest('POST', '/plays', {}, { gameId: mine.game, ...links }),
			rest('PATCH', '/plays/[id]', { id: mine.play }, links),
			tool('log_play', { gameId: mine.game, ...links }),
			tool('update_play', { id: mine.play, ...links })
		])
	];
};

/** A name as Anna has it, in the spelling of Ben. */
const same = (what: string) => `${MARK} ${what}`.toLowerCase();

/** Each of these works in a fresh account, although Anna uses the same names (and the same request id). */
const NAMES = (mine: Ids): Call[] => {
	const game = {
		title: same('game'),
		categories: [same('category')],
		tags: [same('tag')],
		newExplainers: [same('player'), same('former')]
	};
	const play = {
		playedOn: '2026-02-01',
		locationName: same('cabin'),
		newPlayers: [same('player'), same('former')],
		guests: [same('guest'), same('explainer')],
		winners: [same('player'), same('explainer')]
	};
	const labels = (route: string, id: Id, name: string) => [
		action(route, 'create', {}, { name }),
		action(route, 'rename', {}, { id, name })
	];
	const gameForm = { title: game.title, categories: game.categories, tags: game.tags, explainers: game.newExplainers };
	const { locationName, ...people } = play;
	const elsewhere = { ...people, gameId: mine.game, locationId: 'elsewhere', locationName };
	return [
		action(LIST, 'location', {}, { name: same('cabin') }),
		action('/(app)/games/new', 'default', {}, { ...gameForm, locations: '1', locationIds: mine.location }),
		action(`${GAME}/edit`, 'default', { id: mine.game }, gameForm),
		action(`${GAME}/expansions/new`, 'default', { id: mine.game }, { name: same('expansion') }),
		action(EXPANSION, 'save', { id: mine.game, expansion: mine.expansion }, { name: same('expansion') }),
		action('/(app)/diary/new', 'default', {}, { ...elsewhere, requestId: same('request') }),
		action('/(app)/diary/[id]', 'save', { id: mine.play }, elsewhere),
		action(`${MORE}/access`, 'create', {}, { name: same('key'), lifetime: 'custom', until: '2999-12-31' }),
		...labels(`${MORE}/categories`, mine.category, same('category')),
		...labels(`${MORE}/tags`, mine.tag, same('tag')),
		...labels(`${MORE}/locations`, mine.location, same('cabin')),
		...labels(`${MORE}/players`, mine.player, same('player')),
		action(`${MORE}/players`, 'create', {}, { name: same('former') }),

		rest('POST', '/locations', {}, { name: same('cabin') }),
		rest('POST', '/players', {}, { name: same('player') }),
		rest('POST', '/players', {}, { name: same('former') }),
		rest('POST', '/games', {}, { ...game, locationId: mine.location }),
		rest('PATCH', '/games/[id]', { id: mine.game }, game),
		rest('POST', '/games/import', {}, { dryRun: false, rows: [{ ...game, location: 'Ben’s shelf' }] }),
		rest('POST', '/games/[id]/expansions', { id: mine.game }, { name: same('expansion') }),
		rest('PATCH', '/expansions/[id]', { id: mine.expansion }, { name: same('expansion') }),
		rest('POST', '/plays', {}, { ...play, gameId: mine.game, requestId: same('request') }),
		rest('PATCH', '/plays/[id]', { id: mine.play }, play),

		tool('create_location', { name: same('cabin') }),
		tool('create_player', { name: same('player') }),
		tool('create_player', { name: same('former') }),
		tool('create_game', { ...game, locationId: mine.location }),
		tool('update_game', { id: mine.game, ...game }),
		tool('import_games', { dryRun: false, rows: [{ ...game, location: 'Ben’s shelf' }] }),
		tool('add_expansion', { gameId: mine.game, name: same('expansion') }),
		tool('update_expansion', { id: mine.expansion, name: same('expansion') }),
		tool('log_play', { ...play, gameId: mine.game, requestId: same('request') }),
		tool('update_play', { id: mine.play, ...play }),

		// Signing out ends the own session and no other.
		http('POST', '/auth/logout')
	];
};

/** Sends a call that prepares something and has to work. */
async function done(who: Visitor, call: Call): Promise<any> {
	const answer = await call.send(who);
	if (!answer.ok) throw new Error(`${call.surface}: ${answer.status} ${answer.body}`);
	return call.surface.startsWith('action') || answer.body === '' ? null : JSON.parse(answer.body);
}

/** One of everything, all of it small. */
async function little(who: Visitor): Promise<Ids> {
	const location = (await done(who, rest('POST', '/locations', {}, { name: 'Ben’s shelf' }))).id;
	const player = (await done(who, rest('POST', '/players', {}, { name: 'Ben' }))).id;
	const game = await done(
		who,
		rest('POST', '/games', {}, { title: 'Small game', locationId: location, tags: ['Small'], expansions: [{ name: 'More' }] })
	);
	const play = await done(who, rest('POST', '/plays', {}, { gameId: game.id, playedOn: '2026-01-05', playerIds: [player] }));
	const { categories } = await done(who, rest('GET', '/categories'));
	const { tags } = await done(who, rest('GET', '/tags'));
	return {
		location,
		player,
		game: game.id,
		expansion: game.expansions[0].id,
		play: play.id,
		category: categories[0].id,
		tag: tags[0].id,
		key: who.keyId,
		image: NOTHING.image,
		name: 'Ben'
	};
}

/** Everything the app can store, MARK in every text. */
async function everything(who: Visitor, image: Uint8Array): Promise<Ids> {
	const named = async (route: string, what: string): Promise<number> =>
		(await done(who, rest('POST', route, {}, { name: `${MARK} ${what}` }))).id;
	const location = await named('/locations', 'cabin');
	const attic = await named('/locations', 'attic');
	const player = await named('/players', 'player');
	const former = await named('/players', 'former');
	const explainer = await named('/players', 'explainer');
	const details = {
		locationIds: [location, attic],
		minPlayers: 2,
		maxPlayers: 5,
		categories: [`${MARK} category`],
		tags: [`${MARK} tag`],
		edition: `${MARK} edition`,
		description: `${MARK} description`,
		note: `${MARK} note`,
		bggUrl: `https://example.org/${MARK}`,
		rulesUrl: `https://example.org/${MARK}/rules`,
		explainerIds: [explainer, former],
		estimated: ['minPlayers']
	};
	const expansions = [{ name: `${MARK} expansion`, rulesUrl: `https://example.org/${MARK}/expansion` }];
	const create = (title: string, extra: object = {}) =>
		done(who, rest('POST', '/games', {}, { ...details, title: `${MARK} ${title}`, ...extra }));
	const game = await create('game', { expansions });
	const archived = await create('archived');
	await create('unplayed', { playedBefore: false });
	const log = (input: object) => done(who, rest('POST', '/plays', {}, { playedOn: '2026-01-04', note: `${MARK} play`, ...input }));
	const play = await log({
		gameId: game.id,
		playerIds: [player, former],
		guests: [`${MARK} guest`],
		expansionIds: [game.expansions[0].id],
		winners: [`${MARK} player`, `${MARK} guest`],
		requestId: same('request')
	});
	await log({ gameId: archived.id, playerIds: [player], locationName: `${MARK} beach` });
	await done(who, rest('POST', '/games/[id]/archive', { id: archived.id }));
	await done(who, action(`${MORE}/players`, 'retire', {}, { id: former }));
	const { imageId } = await done(who, http('POST', `${GAME}/image`, { id: game.id }, { bytes: image }));
	const idOf = async (kind: 'categories' | 'tags') =>
		(await done(who, rest('GET', `/${kind}`)))[kind].find(({ name }: { name: string }) => name.startsWith(MARK)).id;
	return {
		location,
		player,
		game: game.id,
		expansion: game.expansions[0].id,
		play: play.id,
		category: await idOf('categories'),
		tag: await idOf('tags'),
		key: who.keyId,
		image: imageId,
		name: same('cabin')
	};
}

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
// `exhaustive`: otherwise folders with a dot, such as `.well-known`, are left out.
const endpoints = import.meta.glob<Record<string, unknown>>('/src/routes/**/+server.{ts,js}', { eager: true, exhaustive: true });
const pageServers = import.meta.glob<{ actions?: object }>('/src/routes/**/+page.server.{ts,js}', { eager: true, exhaustive: true });
const pages = import.meta.glob('/src/routes/**/+page*', { exhaustive: true });
const remotes = import.meta.glob('/src/**/*.remote.{ts,js}', { exhaustive: true });
const routeOf = (file: string) => file.replace(/^\/src\/routes/, '').replace(/\/\+[^/]+$/, '') || '/';

/** Every way into the app except the tools, as the files under `src/routes` define them. */
const routes = [
	...new Set(Object.keys(pages).map((file) => `page ${routeOf(file)}`)),
	...Object.entries(pageServers).flatMap(([file, { actions = {} }]) =>
		Object.keys(actions).map((name) => `action ${routeOf(file)} ?/${name}`)
	),
	...Object.entries(endpoints).flatMap(([file, exports]) =>
		METHODS.filter((method) => method in exports).map((method) => `${method} ${routeOf(file)}`)
	),
	// Functions that the browser calls without a route. There are none so far.
	...Object.keys(remotes).map((file) => `remote functions ${file}`)
];

/** The routes that answer to methods they do not know, each with one of these. */
const fallbacks = Object.entries(endpoints).flatMap(([file, exports]) =>
	'fallback' in exports ? [{ route: routeOf(file), method: METHODS.find((method) => method !== 'HEAD' && !(method in exports))! }] : []
);

const fill = (value: string): Ids => Object.fromEntries(RECORDS.map((record) => [record, value])) as unknown as Ids;
const blank = new Uint8Array();
/** FOREIGN with words in place of the ids, to look at without sending it. */
const written = FOREIGN(fill('THEIRS'), fill('mine'), blank);
const theirsIn = (value: unknown): boolean => JSON.stringify(value).includes('THEIRS');
const describeCall = ({ surface, given }: Call) => `${surface} ${JSON.stringify([given.params, given.input])}`;
/** The calls of a list as rows for `it.each`: only the position counts, the ids are not known yet. */
const rows = (calls: Call[]) => calls.map((call, index) => [describeCall(call).slice(0, 200), index] as const);

let app: App;
let anna: Visitor;
let ben: Visitor;
let hers: Ids;
let his: Ids;
let image: Uint8Array;
/** The answers to READS and IMPERSONAL when Ben was still alone. */
let alone: string[];
let before: ReturnType<typeof belongings>;

beforeAll(async () => {
	for (const method of ['info', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
	app = await startApp();
	image = await picture('png', 60, 40);
	ben = visitor(app, 'ben', 'Ben’s key');
	his = await little(ben);
	alone = [];
	for (const call of [...READS(his), ...IMPERSONAL]) alone.push((await call.send(ben)).body);
	anna = visitor(app, 'anna', `${MARK} key`);
	hers = await everything(anna, image);
}, 120_000);

afterAll(async () => {
	await app?.stop();
	vi.restoreAllMocks();
});

/** Nothing of Anna’s has changed since the last call. A change counts once, not against every later call too. */
function untouched(): void {
	const last = before;
	before = belongings(app, anna.account);
	expect(before, 'Anna’s data').toEqual(last);
}

describe('the test itself', () => {
	it('knows every page, form action, endpoint and tool', async () => {
		const { kinds, tools } = await offered(ben);
		// Resources and prompts would be further ways in that nothing here looks at.
		expect(kinds).toEqual(['tools']);
		const present = [...routes, ...tools.map(({ name }) => `tool ${name}`)];
		const covered = new Set([
			...[...READS(his), ...IMPERSONAL, ...written, ...NAMES(his)].map(({ surface }) => surface),
			...Object.keys(EXCEPTIONS),
			// Every tool goes through it.
			'POST /mcp'
		]);
		expect(present.filter((surface) => !covered.has(surface)), 'not in any of the lists in this file').toEqual([]);
		expect([...covered].filter((surface) => !present.includes(surface)), 'no longer exist').toEqual([]);
		// The files are found at all.
		expect(present.length).toBeGreaterThan(80);
	});

	it('gives every id once as somebody else’s, in the address and to the tools', async () => {
		const missing: string[] = [];
		for (const surface of routes.filter((name) => name.includes('[') && !IMPERSONAL.some((call) => call.surface === name))) {
			for (const [, name] of surface.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)) {
				if (!written.some((call) => call.surface === surface && theirsIn(call.given.params[name]))) missing.push(`${surface}: ${name}`);
			}
		}
		const within = (value: unknown, field: string): boolean =>
			typeof value === 'object' &&
			value !== null &&
			Object.entries(value).some(([name, inner]) => (name === field && theirsIn(inner)) || within(inner, field));
		for (const { name, inputSchema } of (await offered(ben)).tools) {
			for (const field of idFields(inputSchema)) {
				if (!written.some((call) => call.surface === `tool ${name}` && within(call.given.input, field))) missing.push(`tool ${name}: ${field}`);
			}
		}
		expect(missing, 'not in FOREIGN').toEqual([]);
	});

	it('has stored something of Anna in every table', () => {
		const empty = Object.entries(belongings(app, anna.account)).filter(([, content]) => content.length === 0);
		expect(empty.map(([table]) => table), 'add it to everything()').toEqual([]);
	});

	it('finds the mark in whatever Anna reads', async () => {
		const without: string[] = [];
		for (const call of READS(hers)) {
			const answer = await call.send(anna);
			if (!answer.ok || !answer.body.includes(MARK)) without.push(describeCall(call));
		}
		expect(without).toEqual([]);
		const own = await http('GET', `${GAME}/image`, { id: hers.game }, { query: { v: hers.image } }).send(anna);
		expect(own.status).toBe(200);
	});
});

describe('Ben', () => {
	// Only now, because reading with a key notes when it was last used. Anna does nothing any more from here on.
	beforeAll(() => {
		before = belongings(app, anna.account);
	});

	it.each(rows([...READS(fill('mine')), ...IMPERSONAL]))('reads the same as before Anna came: %s', async (_, index) => {
		const answer = await [...READS(his), ...IMPERSONAL][index].send(ben);
		untouched();
		expect(answer.all).not.toContain(MARK);
		expect(answer.body).toBe(alone[index]);
	});

	it.each(rows(written))('is told that it does not exist: %s', async (_, index) => {
		const own = () => belongings(app, ben.account, ['last_used_at']);
		const mine = own();
		const answer = await FOREIGN(hers, his, image)[index].send(ben);
		untouched();
		expect(own(), 'Ben’s data').toEqual(mine);
		expect(answer.all).not.toContain(MARK);
		expect(answer.body).toMatch(/doesn’t exist|is not in this play/);
		expect(answer.status).not.toBe(403);
		// Not even the wording tells that the record exists. Forms return what was sent, ids included, so those
		// are left out of the comparison.
		const unknown = await FOREIGN(NOTHING, his, image)[index].send(ben);
		const neutral = (body: string) =>
			body.replaceAll(hers.name, 'NAME').replaceAll(NOTHING.name, 'NAME').replace(/\d+/g, 'NUMBER');
		expect([answer.status, neutral(answer.body)]).toEqual([unknown.status, neutral(unknown.body)]);
	});

	it.each(fallbacks)('gets nowhere with $method $route', async ({ route, method }) => {
		const answer = await http(method, route, { id: hers.game }, method === 'GET' ? {} : { json: {} }).send(ben);
		untouched();
		expect(answer.status).toBe(405);
		expect(answer.all).not.toContain(MARK);
	});
});

describe('A new account', () => {
	it.each(rows(NAMES(fill('mine'))))('can use the names Anna uses: %s', async (_, index) => {
		const somebody = visitor(app, `newcomer-${index}`, 'Key');
		const answer = await NAMES(await little(somebody))[index].send(somebody);
		untouched();
		expect(answer.ok, answer.body).toBe(true);
		// The import reports what is wrong with a row inside a successful answer.
		expect(answer.body).not.toMatch(/"status\\?":\\?"(error|duplicate|created_elsewhere)/);
		expect(answer.all).not.toContain(MARK);
	});
});
