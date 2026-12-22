import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '../support/test';
import { OUTCOME_REASONS } from '../../src/lib/shared/types';
import { freshUser, keyFor, linkFor, restOk, signInAs, withDb } from '../support/api';

// Quality of the layout, independent of the current look: it applies to every design of the app. The check
// therefore selects by role, text and structure of the page, never by classes, colours or sizes from the theme.
//
// For all pages, sheets and forms with 100 games, plus empty states, messages at fields and error pages,
// at 320, 390, 768 and 1280 px, light and dark:
//  - no sideways scrolling,
//  - every visible control at least 44 px high,
//  - no violations of WCAG 2.1 A and AA (axe).
//
// With LAYOUT_SCREENSHOTS=<folder> every run also puts a screenshot there.

const WIDTHS = [320, 390, 768, 1280] as const;
const SCHEMES = ['light', 'dark'] as const;
const HEIGHT: Record<(typeof WIDTHS)[number], number> = { 320: 640, 390: 800, 768: 1024, 1280: 900 };
const TAP = 44;

interface Fixture {
	user: string;
	key: string;
	game: { id: number; title: string };
	/** The game with the title without spaces: the hardest case for narrow areas. */
	long: { id: number; title: string };
	location: number;
	/** A game with all further details. */
	full: number;
	expansion: number;
	coop: number;
	/** A play and a person in it. */
	play: number;
	player: number;
	/** An archived game. */
	archived: number;
	/** Accounts with nothing at all, with only a location and with only one game. */
	empty: { nothing: string; location: string; game: string };
	/** An account whose only game has the title without spaces and all details, with two locations. */
	single: string;
	/** Links to the shelf with 100 games and to an empty one. */
	shared: string;
	sharedEmpty: string;
}
let fx: Fixture;

// Every call of `seed` creates accounts of its own (see `freshUser`); the tests run in parallel.
test.describe.configure({ mode: 'parallel' });

/** 100 games, as a collection has them: all playing times, complexities and categories, long titles, at two locations. */
function collection() {
	const named = [
		'Azul',
		'Catan',
		'Carcassonne',
		'Wingspan',
		'Pandemic',
		'Dominion',
		'Agricola',
		'Codenames',
		'Terraforming Mars',
		'Das verrückte Labyrinth',
		'Die Siedler von Catan: Städte und Ritter, Erweiterung für fünf bis sechs Spieler (Sonderausgabe)',
		'Nochmallangeraneinandergeschriebenerwortbestandteiletitelohneleerzeichenzumumbrechen'
	];
	const durations = [20, 30, 45, 60, 90, 150, null];
	const complexities = ['light', 'medium', 'heavy', null] as const;
	const categories = [[], ['Tile-laying'], ['Card game'], ['Dice game'], ['Hexagons'], ['Family', 'Children'], ['Strategy']];
	return Array.from({ length: 100 }, (_, index) => {
		// Catan and the title without spaces are for crowds: the widest ranges a tile and a page can get.
		const crowd = index === 1 || index === 11;
		const minPlayers = crowd ? 100 : 1 + (index % 3);
		const maxPlayers = crowd ? 999 : minPlayers + 1 + (index % 4);
		const known = index % 9 !== 0;
		return {
			title: named[index] ?? `Game ${String(index + 1).padStart(3, '0')}`,
			location: index % 7 === 0 ? 'Cellar' : 'Home',
			...(known ? { minPlayers, maxPlayers } : {}),
			...(known && index % 2 === 0 ? { bestPlayers: [minPlayers + 1], poorPlayers: maxPlayers > minPlayers + 1 ? [maxPlayers] : [] } : {}),
			...(durations[index % durations.length] ? { maxMinutes: durations[index % durations.length] } : {}),
			...(complexities[index % complexities.length] ? { complexity: complexities[index % complexities.length] } : {}),
			categories: categories[index % categories.length],
			...(index % 5 === 0 ? { note: 'A note about the game that also appears in the details and is a little longer.' } : {}),
			...(index % 4 === 0 && known ? { estimated: ['minPlayers', 'maxPlayers'] } : {})
		};
	});
}

async function seed() {
	const user = freshUser('layout');
	const key = keyFor(user);
	const location: number = (await restOk(key, 'POST', '/locations', { name: 'Home' }, 201)).id;
	await restOk(key, 'POST', '/locations', { name: 'Cellar' }, 201);
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows: collection() });
	const games: { id: number; title: string }[] = (await restOk(key, 'GET', '/games')).games;
	expect(games).toHaveLength(100);
	// Plays with players and notes, so that diary, stats and details are filled.
	for (const [index, game] of games.slice(0, 14).entries()) {
		for (let count = 0; count <= index % 3; count += 1) {
			await restOk(
				key,
				'POST',
				'/plays',
				{
					gameId: game.id,
					playedOn: `2026-1${index % 2}-${String(1 + ((index + count) % 28)).padStart(2, '0')}`,
					newPlayers: ['Anna', 'Ben', 'Clara'].slice(0, 1 + (index % 3)),
					note: index % 2 ? 'Close, but fun.' : null,
					...[{}, { outcome: 'great' }, { outcome: 'didnt_fit', outcomeReasons: [...OUTCOME_REASONS] }][(index + count) % 3]
				},
				201
			);
		}
	}
	// Archived games for the page “Archived games”; two keys for the access page.
	for (const game of games.slice(60, 63)) await restOk(key, 'POST', `/games/${game.id}/archive`, {});
	keyFor(user, true);
	const long = games.find(({ title }) => title.startsWith('Nochmallang')) ?? games[0];
	// A person with a long name and one to edit, plus an archived game without a location.
	await restOk(key, 'POST', '/players', { name: 'Maximiliane-Theodora-Wilhelmine-von-Hohenlohe' }, 201);
	const player: number = (await restOk(key, 'POST', '/players', { name: 'Dana' }, 201)).id;
	withDb((db) => db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(games[61].id));
	const empty = { nothing: freshUser('layout-nothing'), location: freshUser('layout-location'), game: freshUser('layout-game') };
	await restOk(keyFor(empty.location), 'POST', '/locations', { name: 'Home' }, 201);
	const single = keyFor(empty.game);
	const shelf: number = (await restOk(single, 'POST', '/locations', { name: 'Home' }, 201)).id;
	await restOk(single, 'POST', '/games', { title: 'Azul', locationId: shelf }, 201);
	const one = freshUser('layout-single');
	const oneKey = keyFor(one);
	const place: number = (await restOk(oneKey, 'POST', '/locations', { name: 'Home' }, 201)).id;
	await restOk(oneKey, 'POST', '/locations', { name: 'Cellar' }, 201);
	const details = { minPlayers: 2, maxPlayers: 4, maxMinutes: 45, poorPlayers: [4] };
	await restOk(oneKey, 'POST', '/games', { title: long.title, locationId: place, ...details }, 201);
	const full = games[40].id;
	const people: { id: number }[] = (await restOk(key, 'GET', '/players')).players;
	await restOk(key, 'PATCH', `/games/${full}`, {
		edition: 'Second Edition',
		minPlayers: 100,
		maxPlayers: 999,
		bestPlayers: [100, 250],
		poorPlayers: [999],
		year: 2020,
		description: 'Draft cards and build a wonder of the world over three ages, right beside your neighbours.',
		minAge: 10,
		weight: 2.27,
		bggRating: 7.8,
		bggRatedOn: '2026-12-01',
		bggUrl: 'https://example.org/game',
		rulesUrl: 'https://example.org/rules.pdf',
		categories: ['Family', 'Strategy', 'Party', 'Thematic', 'Abstract', 'Children', 'War', 'Customizable', 'Nochmallanggeschriebenekategorieohnepaus'],
		tags: ['Drafting', 'Card game', 'Nochmallanggeschriebenesschlagwortohnepause'.slice(0, 40)],
		locationIds: (await restOk(key, 'GET', '/locations')).locations.map(({ id }: { id: number }) => id),
		mode: 'competitive',
		feel: ['sociable', 'thinky', 'relaxed', 'tense'],
		setupMinutes: 5,
		explainMinutes: 15,
		explainerIds: people.map(({ id }) => id),
		estimated: ['weight', 'categories', 'mode', 'feel', 'setupMinutes', 'explainMinutes', 'minAge', 'year']
	});
	// The last one has a name without spaces: the hardest case for narrow areas.
	const added: { id: number }[] = [];
	for (const body of [
		{ name: 'Leaders', year: 2021, minPlayers: 100, maxPlayers: 999, maxMinutes: 60, rulesUrl: 'https://example.org/leaders.pdf' },
		{ name: 'Nochmallangeraneinandergeschriebenererweiterungsname' }
	]) {
		added.push(await restOk(key, 'POST', `/games/${full}/expansions`, body, 201));
	}
	await restOk(key, 'POST', '/plays', { gameId: full, expansionIds: added.map(({ id }) => id) }, 201);
	// Somebody off the list, for the page People.
	const former = await restOk(key, 'POST', '/players', { name: 'Nochmallangergeschriebenernameohnepause' }, 201);
	withDb((db) => db.prepare("UPDATE players SET retired_at = '2026-12-01T10:00:00.000Z' WHERE id = ?").run(former.id));
	// A huge round, for the form of a play and the diary.
	const crowd = Array.from({ length: 96 }, (_, index) => `Villager ${index + 1}`);
	const unfit = { gameId: full, playedOn: '2026-11-02', newPlayers: ['Anna', 'Ben'], guests: ['Nochmallangergeschriebenergastohnepausen', 'Jonas', ...crowd], outcome: 'didnt_fit', outcomeReasons: [...OUTCOME_REASONS], winners: ['Nochmallangergeschriebenergastohnepausen', 'Anna'] };
	const huge: number = (await restOk(key, 'POST', '/plays', unfit, 201)).id;
	// A winner with a long name, for the line in the stats.
	await restOk(key, 'POST', '/plays', { gameId: full, playedOn: '2026-11-01', playerIds: people.map(({ id }) => id), winners: ['Maximiliane-Theodora-Wilhelmine-von-Hohenlohe'] }, 201);
	const coop = games[41].id;
	await restOk(key, 'PATCH', `/games/${coop}`, { mode: 'cooperative' });
	await restOk(key, 'POST', '/plays', { gameId: coop, playedOn: '2026-11-03', won: false }, 201);
	const LONG = { note: 'Nochmallangergeschriebenernotiztextohneleerzeichenfuerdieliste', shownName: 'Maximiliane-Theodora-Wilhelmine-von-Ho' };
	const shared = linkFor(user, { ...LONG, note: LONG.note.slice(0, 60) });
	// Two without a note from the same day: their titles have the time.
	linkFor(user, { shownName: 'Kim', lifetime: '7' });
	linkFor(user, { lifetime: '30' });
	linkFor(user, { note: 'Book club', lifetime: 'none' });
	const sharedEmpty = linkFor(empty.nothing);
	fx = { shared, sharedEmpty, full, coop, expansion: added[0].id, play: huge, player, archived: games[60].id, empty, single: one, user, key, game: games.find(({ title }) => title === 'Azul') ?? games[0], long, location };
}

/** Opens the groups of further details in the form for games. */
async function openGroups(page: Page) {
	const groups = page.locator('form summary');
	await expect(groups).toHaveCount(4);
	for (const group of await groups.all()) await group.click();
}

interface Area {
	name: string;
	/** Account, if not the one with 100 games. */
	user?: () => string;
	/** What has to be done before the check, for example submitting a form with errors. */
	prepare?: (page: Page) => Promise<unknown>;
	path: () => string;
	/** How to tell that the page (or a sheet on it) is there. */
	ready: (page: Page) => ReturnType<Page['locator']>;
	/** A page that is only text, with nothing to tap. */
	bare?: true;
	/** Is it in a sheet (`dialog`) at this width? */
	sheet?: (width: number) => boolean;
}

const ask = (page: Page) => page.getByRole('button', { name: 'What shall we play?' }).click();
const heading = (name: string) => (page: Page) => page.getByRole('heading', { name, level: 1 });
const AREAS: Area[] = [
	{ name: 'Games', path: () => '/games', ready: heading('Games') },
	{
		name: 'Suggestion',
		user: () => fx.single,
		path: () => '/games?players=4&minutes=60',
		prepare: ask,
		ready: (page) => page.getByText('Not great with four, up to 45 min.'),
		sheet: () => true
	},
	{
		name: 'Suggestion with missing details',
		user: () => fx.empty.game,
		path: () => '/games?players=4&minutes=60',
		prepare: ask,
		ready: (page) => page.getByText('are missing here'),
		sheet: () => true
	},
	{
		name: 'Suggestion: nothing fits',
		user: () => fx.single,
		path: () => '/games?players=7',
		prepare: ask,
		ready: (page) => page.getByText('None of your games is for seven players.'),
		sheet: () => true
	},
	{
		name: 'Suggestion: no more games',
		user: () => fx.single,
		path: () => '/games',
		prepare: async (page) => {
			await ask(page);
			await page.getByRole('button', { name: 'Another one' }).click();
		},
		ready: (page) => page.getByText('That was the only game that fits'),
		sheet: () => true
	},
	{ name: 'Diary', path: () => '/diary', ready: heading('Diary') },
	{ name: 'Stats', path: () => '/stats', ready: heading('Stats') },
	{ name: 'Stats, full list', path: () => '/stats?list=open', ready: (page) => page.getByRole('dialog'), sheet: () => true },
	{ name: 'My stuff', path: () => '/more', ready: heading('My stuff') },
	{
		name: 'Details',
		path: () => `/games/${fx.game.id}`,
		ready: (page) => page.getByRole('heading', { name: fx.game.title, level: 2 }),
		// At every width a full page on top of the collection.
		sheet: () => true
	},
	{
		name: 'Details, title without spaces',
		path: () => `/games/${fx.long.id}`,
		ready: (page) => page.getByRole('heading', { name: fx.long.title, level: 2 }),
		sheet: () => true
	},
	{ name: 'Form: add a game', path: () => '/games/new', ready: (page) => page.getByLabel('Title') },
	{
		name: 'Form: edit a game',
		path: () => `/games/${fx.game.id}/edit`,
		ready: (page) => page.getByLabel('Title')
	},
	{ name: 'Form: log a play', path: () => '/diary/new', ready: (page) => page.getByRole('dialog', { name: 'Log a play' }), sheet: () => true },
	{
		name: 'Form: log a play that didn’t fit',
		path: () => '/diary/new',
		prepare: async (page) => {
			await page.getByRole('button', { name: 'Didn’t fit' }).click();
			await page.getByRole('button', { name: 'Too complicated' }).click();
		},
		ready: (page) => page.getByRole('group', { name: 'What was it?' }),
		sheet: () => true
	},
	{ name: 'Locations', path: () => '/more/locations', ready: heading('Where your games are') },
	{ name: 'Edit location', path: () => `/more/locations?edit=${fx.location}`, ready: (page) => page.getByRole('dialog'), sheet: () => true },
	{ name: 'Categories', path: () => '/more/categories', ready: heading('Categories') },
	{ name: 'Tags', path: () => '/more/tags', ready: heading('Tags') },
	{
		name: 'Edit category',
		path: () => '/more/categories',
		prepare: (page) => page.getByRole('link', { name: /^Strategy/ }).click(),
		ready: (page) => page.getByRole('dialog', { name: 'Strategy' }),
		sheet: () => true
	},
	{ name: 'Players', path: () => '/more/players', ready: heading('People') },
	{ name: 'Archive', path: () => '/more/archive', ready: heading('Archive') },
	{ name: 'Connect agent', path: () => '/more/access', ready: heading('Connect agent') },
	...['Claude Code', 'Codex', 'Other'].map((agent) => ({
		name: `Connect agent, ${agent}`,
		path: () => '/more/access',
		prepare: (page: Page) => page.getByRole('radio', { name: agent }).check(),
		ready: (page: Page) => page.getByRole('radio', { name: agent, checked: true })
	})),
	{
		name: 'Connect agent, rotating a key',
		path: () => '/more/access',
		prepare: async (page: Page) => {
			await page.getByRole('button', { name: /^Rotate/ }).first().click();
			await page.getByLabel('How long should it work?').last().selectOption('custom');
		},
		ready: (page: Page) => page.getByLabel('Last day')
	},
	{ name: 'Share your shelf', path: () => '/more/share', ready: heading('Share your shelf') },
	{
		name: 'Share your shelf, a new link',
		user: () => fx.empty.location,
		path: () => '/more/share',
		prepare: (page: Page) => page.getByRole('button', { name: 'Create link' }).click(),
		ready: (page: Page) => page.getByText('Link created. You can copy or share it now.')
	},
	{
		name: 'Share your shelf, deleting a link',
		path: () => '/more/share',
		prepare: (page: Page) => page.getByRole('button', { name: /^Delete: Book club/ }).click(),
		ready: (page: Page) => page.getByRole('button', { name: 'Yes, delete' })
	},
	{ name: 'Shared shelf', path: () => fx.shared, ready: heading('Maximiliane-Theodora-Wilhelmine-von-Ho’s games') },
	{ name: 'Shared shelf, a tile with advice', path: () => `${fx.shared}?players=4`, ready: (page) => page.getByText(/^\d+ match(?:es)?$/) },
	{ name: 'Shared shelf, no match', path: () => `${fx.shared}?q=xyz`, ready: (page) => page.getByRole('heading', { name: 'No game fits' }) },
	{ name: 'Shared shelf, empty', path: () => fx.sharedEmpty, ready: (page) => page.getByText('Nothing on the shelf yet') },
	{ name: 'Shared shelf, unavailable', path: () => '/s/wrong', bare: true, ready: heading('No longer available') },
	{ name: 'Stats, all ranks', path: () => '/stats?list=most', ready: (page) => page.getByRole('dialog'), sheet: () => true },
	{ name: 'Form: edit a play', path: () => `/diary/${fx.play}`, ready: (page) => page.getByRole('dialog', { name: 'Edit play' }), sheet: () => true },
	{ name: 'Edit player', path: () => `/more/players?edit=${fx.player}`, ready: (page) => page.getByRole('dialog'), sheet: () => true },
	{ name: 'Details, archived game', path: () => `/games/${fx.archived}`, ready: (page) => page.getByText('In the archive, no longer on the shelf.'), sheet: () => true },
	{ name: 'Save a copy', path: () => '/more/export', ready: heading('Save a copy') },
	{ name: 'What’s new', path: () => '/more/whats-new', ready: heading('What’s new') },
	{ name: 'About and licences', path: () => '/more/about', ready: heading('About and licences') },
	{ name: 'Error page', path: () => '/no-such-page', ready: heading('This page doesn’t exist') },
	{ name: 'Failed sign-in', path: () => '/auth/callback?code=x&state=y', ready: heading('That didn’t work') },
	{ name: 'Games, hidden by the filters', path: () => '/games?q=catan&players=7', ready: (page) => page.getByRole('heading', { name: 'Hidden by the filters' }) },
	{ name: 'Games, only similar titles', path: () => '/games?q=azzul', ready: (page) => page.getByText('No exact match for “azzul”') },
	{ name: 'Games without a match', path: () => '/games?q=xyz', ready: (page) => page.getByRole('heading', { name: 'No game fits' }) },
	{
		name: 'Details, everything filled in',
		path: () => `/games/${fx.full}`,
		prepare: async (page) => {
			const parts = page.getByRole('dialog').locator('summary');
			await expect(parts).toHaveCount(4);
			for (const part of await parts.all()) await part.click();
		},
		ready: (page) => page.getByRole('link', { name: 'BoardGameGeek' }),
		sheet: () => true
	},
	{
		name: 'Form: edit a game, all groups open',
		path: () => `/games/${fx.full}/edit`,
		prepare: openGroups,
		ready: (page) => page.getByLabel('Link to the rules')
	},
	{ name: 'Form: add an expansion', path: () => `/games/${fx.full}/expansions/new`, ready: heading('Add expansion') },
	{
		name: 'Form: expansion with an error',
		path: () => `/games/${fx.full}/expansions/${fx.expansion}`,
		prepare: async (page) => {
			await page.getByLabel('Link to the rules').fill('example.org');
			await page.getByRole('button', { name: 'Save' }).click();
		},
		ready: (page) => page.locator('input[aria-invalid=true]')
	},
	{
		name: 'Form: log a play somewhere else',
		path: () => '/diary/new',
		prepare: (page) => page.getByRole('dialog').getByLabel('Location').selectOption('Somewhere else …'),
		ready: (page) => page.getByLabel('Where?'),
		sheet: () => true
	},
	{
		name: 'Form: log a play with guests',
		path: () => '/diary/new',
		prepare: async (page) => {
			const field = page.getByRole('combobox', { name: 'Who played?' });
			await field.fill('Nochmallangergeschriebenergastohnepausen');
			await field.press('Enter');
			await field.fill('Eva');
		},
		ready: (page) => page.getByRole('option', { name: /to People/ }),
		sheet: () => true
	},
	{
		name: 'Form: log a play and who won',
		path: () => '/diary/new',
		prepare: async (page) => {
			const field = page.getByRole('combobox', { name: 'Who played?' });
			for (const name of ['Nochmallangergeschriebenergastohnepausen', 'Anna', 'Ben']) {
				await field.fill(name);
				await field.press('Enter');
			}
			// The suggestions stay open for the next person and would lie above the question.
			await field.press('Tab');
			await page.getByRole('group', { name: 'Who won?' }).getByRole('button', { name: /^Nochmal/ }).click();
		},
		ready: (page) => page.getByRole('group', { name: 'Who won?' }),
		sheet: () => true
	},
	{
		name: 'Form: log a cooperative play',
		path: () => `/diary/new?game=${fx.coop}`,
		prepare: (page) => page.getByRole('button', { name: 'No', exact: true }).click(),
		ready: (page) => page.getByRole('group', { name: 'Did you win?' }),
		sheet: () => true
	},
	{
		name: 'Form: log a play with expansions',
		path: () => `/diary/new?game=${fx.full}`,
		ready: (page) => page.getByRole('group', { name: 'Which expansions?' }),
		sheet: () => true
	},
	{
		name: 'Form: suggestions for categories',
		path: () => `/games/${fx.full}/edit`,
		prepare: async (page) => {
			await page.getByRole('combobox', { name: 'Categories' }).pressSequentially('e');
		},
		ready: (page) => page.getByRole('option', { name: 'Create “e”' })
	},
	{
		name: 'Form: game with an error',
		path: () => `/games/${fx.game.id}/edit`,
		prepare: async (page) => {
			await page.getByLabel('Minimum players').fill('many');
			await page.getByRole('button', { name: 'Save' }).click();
		},
		ready: (page) => page.locator('input[aria-invalid=true]')
	},
	{
		name: 'Form: play with an error',
		path: () => '/diary/new',
		prepare: (page) => page.getByRole('dialog').getByRole('button', { name: 'Log a play' }).click(),
		ready: (page) => page.locator('select[aria-invalid=true]'),
		sheet: () => true
	},
	{ name: 'Empty: no location', user: () => fx.empty.nothing, path: () => '/games', ready: (page) => page.getByText('Add a location first') },
	{ name: 'Empty: no game', user: () => fx.empty.location, path: () => '/games', ready: (page) => page.getByText('Nothing on the shelf yet') },
	{ name: 'Empty: diary', user: () => fx.empty.game, path: () => '/diary', ready: (page) => page.getByText('No play logged yet') },
	{ name: 'Empty: stats', user: () => fx.empty.nothing, path: () => '/stats', ready: (page) => page.getByText('Nothing to count yet') },
	{ name: 'Empty: stats without plays', user: () => fx.empty.game, path: () => '/stats', ready: (page) => page.getByText('Log your first play') },
	{ name: 'Empty: locations', user: () => fx.empty.nothing, path: () => '/more/locations', ready: (page) => page.getByText('No location yet') },
	{ name: 'Empty: links', user: () => fx.empty.game, path: () => '/more/share', ready: (page) => page.getByText('No link yet') },
	{ name: 'Empty: players', user: () => fx.empty.nothing, path: () => '/more/players', ready: (page) => page.getByText('Nobody added yet') },
	{ name: 'Empty: archive', user: () => fx.empty.nothing, path: () => '/more/archive', ready: (page) => page.getByText('The archive is empty') }
];

/** Runs in the browser: everything the checks want to know about the page. */
function inspectPage(tap: number) {
	const isVisible = (element: Element) => {
		if (!(element as HTMLElement).checkVisibility({ visibilityProperty: true })) return false;
		const box = element.getBoundingClientRect();
		// Hidden except for screen readers (1 px) or without area: nothing anybody taps.
		return box.width > 1 && box.height > 1;
	};
	const describe = (element: Element) => {
		const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
		const role = element.getAttribute('role') ?? (element as HTMLInputElement).type ?? '';
		return `${element.tagName.toLowerCase()}${role ? `[${role}]` : ''} “${name}”`;
	};

	// 1. Sideways scrolling: the page itself, the content, every open sheet and every area that scrolls inside
	// (the content of a sheet, a column, the bar): every visible element whose overflow does not stay
	// visible (`overflow-x` is not `visible`) and whose content is wider than itself. What is only there for
	// screen readers (1 px, cut off) does not count; `isVisible` filters that out.
	const scrolling: string[] = [];
	const overflows = (element: Element) => element.scrollWidth > element.clientWidth + 1;
	for (const [name, element] of [
		['html', document.documentElement],
		['body', document.body],
		...Array.from(document.querySelectorAll('main')).map((node) => [describe(node), node] as const)
	] as const) {
		if (overflows(element)) scrolling.push(`${name}: scrollWidth ${element.scrollWidth} > clientWidth ${element.clientWidth}`);
	}
	// Which inner areas were checked (label: tag, in a sheet or not); this is how the tests see that they are covered.
	const areas: string[] = [];
	for (const element of document.querySelectorAll('*')) {
		if (!isVisible(element) || getComputedStyle(element).overflowX === 'visible') continue;
		areas.push(`${element.tagName.toLowerCase()}${element.parentElement?.closest('dialog') ? ' in a sheet' : ''}`);
		if (!overflows(element)) continue;
		scrolling.push(
			`${describe(element)} (overflow-x ${getComputedStyle(element).overflowX}): scrollWidth ${element.scrollWidth} > clientWidth ${element.clientWidth}`
		);
	}

	// 2. Controls: height of the tap target. For checkboxes and radio buttons their label counts too,
	// because a tap on it switches them.
	const selector = [
		'a[href]',
		'button',
		'input:not([type="hidden"])',
		'select',
		'textarea',
		'summary',
		'[role="button"]',
		'[role="link"]',
		'[role="switch"]',
		'[role="tab"]',
		'[role="checkbox"]',
		'[role="radio"]',
		'[tabindex]:not([tabindex="-1"])'
	].join(', ');
	const small: string[] = [];
	let controls = 0;
	for (const element of document.querySelectorAll(selector)) {
		if (!isVisible(element)) continue;
		controls += 1;
		const labels = Array.from((element as HTMLInputElement).labels ?? []);
		const heights = [element, ...labels].filter((node) => isVisible(node)).map((node) => node.getBoundingClientRect().height);
		const height = Math.max(...heights);
		if (height < tap - 0.5) small.push(`${describe(element)}: ${Math.round(height * 10) / 10} px high`);
	}
	return { scrolling, small, controls, areas };
}

// Checks the check: a page with exactly the faults it should find, and one without.
test.describe('The check recognises violations', () => {
	const broken = `<!doctype html><html lang="en"><title>t</title><body style="margin:0">
		<main><h1>Test</h1>
		<button style="height:20px">Small</button>
		<a href="/x" style="display:inline-block;height:30px">Link</a>
		<label><input type="checkbox" style="width:16px;height:16px"> Checkbox with a label in small type</label>
		<button style="height:48px">Large enough</button>
		<div style="width:900px;height:10px;background:#ccc"></div>
		<p style="color:#777;background:#888">Too little contrast</p>
		<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></main></body></html>`;
	const sound = `<!doctype html><html lang="en"><title>t</title><body style="margin:0">
		<main><h1>Test</h1><button style="height:48px">Large enough</button>
		<label style="display:block;height:48px"><input type="checkbox"> Checkbox</label></main></body></html>`;

	test('controls that are too small, sideways scrolling and axe violations', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(broken);
		const found = await page.evaluate(inspectPage, TAP);
		expect(found.small).toHaveLength(2);
		expect(found.small.join('\n')).toContain('Small');
		expect(found.small.join('\n')).toContain('Link');
		expect(found.scrolling.length).toBeGreaterThan(0);
		const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
		expect(axe.violations.map(({ id }) => id)).toEqual(expect.arrayContaining(['image-alt', 'color-contrast']));
	});

	// The page's `scrollWidth` does not notice areas that scroll inside: a sheet (`dialog`) and a column
	// (`aside`) have their own scrolling, in which something can be too wide without the page getting wider.
	test('content that is too wide in a sheet or in a column', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(`<!doctype html><html lang="en"><title>t</title><body style="margin:0">
			<main><h1>Test</h1></main>
			<dialog open style="position:fixed;inset:0;width:100%;margin:0;padding:0;overflow:hidden">
				<div style="max-height:300px;overflow-y:auto"><div style="width:700px;height:20px;background:#ccc">too wide</div></div>
			</dialog>
			<aside style="width:200px;height:100px;overflow-y:auto"><div style="width:600px;height:20px;background:#ccc">too wide</div></aside>
		</body></html>`);
		const found = await page.evaluate(inspectPage, TAP);
		const list = found.scrolling.join('\n');
		// The page itself does not scroll (the sheet is fixed, the column cuts off): only looking inside finds it.
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
		expect(found.scrolling).toHaveLength(2);
		expect(list).toMatch(/^div .*overflow-x auto/m);
		expect(list).toMatch(/^aside .*overflow-x auto/m);
		expect(found.areas).toEqual(expect.arrayContaining(['dialog', 'div in a sheet', 'aside']));
	});

	test('text only for screen readers and cut-off edges do not count as overflow', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(`<!doctype html><html lang="en"><title>t</title><body style="margin:0">
			<main><h1>Test</h1>
			<p style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">A very long text only for screen readers that reaches far beyond the edges of its box</p>
			</main></body></html>`);
		const found = await page.evaluate(inspectPage, TAP);
		expect(found.scrolling).toEqual([]);
	});

	test('a page without faults passes', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(sound);
		const found = await page.evaluate(inspectPage, TAP);
		expect(found).toMatchObject({ scrolling: [], small: [], controls: 2 });
		const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
		expect(axe.violations).toEqual([]);
	});
});

test.describe('Layout with 100 games', () => {
	test.beforeAll(seed);

	for (const scheme of SCHEMES) {
		test.describe(scheme, () => {
			test.use({ colorScheme: scheme, reducedMotion: 'reduce' });

			for (const width of WIDTHS) {
				for (const area of AREAS) {
					test(`${area.name} at ${width} px`, async ({ page }) => {
						await signInAs(page.context(), area.user?.() ?? fx.user);
						await page.setViewportSize({ width, height: HEIGHT[width] });
						await page.goto(area.path());
						await area.prepare?.(page);
						await expect(area.ready(page).first()).toBeVisible();
						await page.waitForLoadState('networkidle');
						await page.evaluate(() => document.fonts.ready);

						const found = await page.evaluate(inspectPage, TAP);
						test.info().annotations.push({ type: 'checked controls', description: String(found.controls) });
						test.info().annotations.push({ type: 'checked inner areas', description: [...new Set(found.areas)].join(', ') });
						// The check reaches the inner areas of the app: the sheet and its content.
						if (area.sheet?.(width)) expect(found.areas, 'the sheet is covered').toContain('dialog');
						if (area.sheet?.(width)) expect(found.areas, 'its content is covered').toContain('div in a sheet');
						if (area.bare) expect(found.controls, 'nothing to tap').toBe(0);
						else expect(found.controls, 'there are controls to check').toBeGreaterThan(0);
						expect(found.scrolling, 'no sideways scrolling').toEqual([]);
						expect(found.small, `controls at least ${TAP} px high`).toEqual([]);

						const axe = await new AxeBuilder({ page })
							.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
							.analyze();
						expect(
							axe.violations.map(
								({ id, help, nodes }) => `${id} (${help}): ${nodes.slice(0, 4).map((node) => node.target.join(' ')).join(' | ')}`
							),
							'no violations of WCAG 2.1 A and AA'
						).toEqual([]);

						const folder = process.env.LAYOUT_SCREENSHOTS;
						if (folder) {
							mkdirSync(folder, { recursive: true });
							const file = `${area.name.replace(/[^A-Za-z]+/g, '-')}-${width}-${scheme}.png`;
							await page.screenshot({ path: join(folder, file) });
						}
					});
				}
			}
		});
	}
});
