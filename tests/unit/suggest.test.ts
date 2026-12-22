import { describe, expect, it } from 'vitest';
import {
	obstacle,
	obstacleText,
	reasonText,
	sinceLastPlay,
	suggestions,
	type Evening
} from '#lib/games/suggest.js';
import type { Game } from '#lib/shared/types.js';
import { texts } from '../support/texts';

type Candidate = Pick<
	Game,
	| 'id'
	| 'title'
	| 'locationIds'
	| 'minPlayers'
	| 'maxPlayers'
	| 'bestPlayers'
	| 'poorPlayers'
	| 'minMinutes'
	| 'maxMinutes'
	| 'playedBefore'
>;

let nextId = 1;
/** Fits two to four players and takes 45 minutes, at location 1. */
const item = (title: string, over: Partial<Candidate> = {}): Candidate => ({
	id: nextId++,
	title,
	locationIds: [1],
	minPlayers: 2,
	maxPlayers: 4,
	bestPlayers: [],
	poorPlayers: [],
	minMinutes: null,
	maxMinutes: 45,
	playedBefore: null,
	...over
});

const TODAY = '2026-12-20';
const ANY: Evening = { players: null, minutes: null, locationId: null };
const evening = (over: Partial<Evening>): Evening => ({ ...ANY, ...over });

/** The order in which the games are suggested; without `luck` every game has the same. */
const order = (
	games: Candidate[],
	over: Partial<Evening> = {},
	{ played = {}, luck = {} }: { played?: Record<string, string>; luck?: Record<string, number> } = {}
) => {
	const lastPlayed = new Map(
		games.filter(({ title }) => played[title]).map(({ id, title }) => [id, played[title]])
	);
	return suggestions(games, evening(over), { lastPlayed, today: TODAY }, ({ title }) => luck[title] ?? 0.5);
};
const titles = (...args: Parameters<typeof order>) => order(...args).map(({ game }) => game.title);

describe('suggestions', () => {
	it('contain only games for this number of players', () => {
		const games = [
			item('Two to four'),
			item('From five', { minPlayers: 5, maxPlayers: 8 }),
			item('Up to three', { maxPlayers: 3 }),
			item('At most three, minimum unknown', { minPlayers: null, maxPlayers: 3 })
		];
		expect(titles(games, { players: 4 })).toEqual(['Two to four']);
	});

	it('contain only games that end in time, judged by the longest playing time', () => {
		const games = [
			item('Exactly', { maxMinutes: 60 }),
			item('Maybe longer', { minMinutes: 30, maxMinutes: 90 }),
			item('At least too long', { minMinutes: 90, maxMinutes: null })
		];
		expect(titles(games, { minutes: 60 })).toEqual(['Exactly']);
	});

	it('contain only games at the location, also if it is a further one', () => {
		const games = [item('Elsewhere', { locationIds: [2] }), item('Both', { locationIds: [2, 1] })];
		expect(titles(games, { locationId: 1 })).toEqual(['Both']);
		expect(titles(games)).toHaveLength(2);
	});

	it('start with “best with” and end with “not great with”, however lucky the others are', () => {
		const games = [
			item('Poor', { poorPlayers: [4] }),
			item('Neutral', { bestPlayers: [3] }),
			item('Best', { bestPlayers: [4] })
		];
		const luck = { Poor: 0, Neutral: 0.5, Best: 0.999 };
		expect(titles(games, { players: 4 }, { luck })).toEqual(['Best', 'Neutral', 'Poor']);
	});

	it('come with missing details only after everything that fits for certain, and name them', () => {
		const games = [
			item('No players', { minPlayers: null, maxPlayers: null, bestPlayers: [4] }),
			item('No maximum', { maxPlayers: null }),
			item('No time', { maxMinutes: null }),
			item('Nothing', { minPlayers: null, maxPlayers: null, maxMinutes: null }),
			item('Poor but certain', { poorPlayers: [4] })
		];
		const result = order(games, { players: 4, minutes: 60 }, { luck: { 'Poor but certain': 0.999 } });
		expect(result[0]).toMatchObject({ game: { title: 'Poor but certain' }, missing: [] });
		expect(Object.fromEntries(result.map(({ game, missing }) => [game.title, missing]))).toEqual({
			'Poor but certain': [],
			'No players': ['players'],
			'No maximum': ['players'],
			'No time': ['minutes'],
			Nothing: ['players', 'minutes']
		});
	});

	it('do not mind a missing detail nobody asked for', () => {
		const [only] = order([item('No time', { maxMinutes: null })], { players: 4 });
		expect(only.missing).toEqual([]);
	});

	it('prefer what was last played long ago, with equal luck', () => {
		const games = [item('Today'), item('Last month'), item('Last week'), item('Half a year')];
		const played = {
			Today: TODAY,
			'Last week': '2026-12-13',
			'Last month': '2026-11-20',
			'Half a year': '2026-06-20'
		};
		expect(titles(games, {}, { played })).toEqual(['Half a year', 'Last month', 'Last week', 'Today']);
	});

	it('treat never played like played long ago', () => {
		const games = [item('Last month'), item('Never'), item('Years ago')];
		const played = { 'Last month': '2026-11-20', 'Years ago': '2020-01-01' };
		expect(titles(games, {}, { played })).toEqual(['Never', 'Years ago', 'Last month']);
		// Equal chances: luck alone decides between the two.
		expect(titles(games, {}, { played, luck: { 'Years ago': 0.4 } })[0]).toBe('Years ago');
	});

	it('let a lucky game pass one that was played longer ago', () => {
		const games = [item('Never'), item('Last month')];
		const played = { 'Last month': '2026-11-20' };
		expect(titles(games, {}, { played, luck: { 'Last month': 0.01 } })).toEqual(['Last month', 'Never']);
	});

	it('contain every game once, also with the luck at its limits', () => {
		const games = Array.from({ length: 20 }, (_, index) => item(`Game ${index}`));
		const luck = Object.fromEntries(games.map(({ title }, index) => [title, index % 2 ? 0 : 1 - Number.EPSILON]));
		expect(new Set(titles(games, {}, { luck })).size).toBe(20);
		expect(titles(games, {}, { luck })).toHaveLength(20);
	});

	it('work with one game and with none', () => {
		expect(titles([item('Only one')], { players: 3, minutes: 60, locationId: 1 })).toEqual(['Only one']);
		expect(titles([item('Only one')], { players: 7 })).toEqual([]);
		expect(titles([])).toEqual([]);
	});
});

describe('obstacle', () => {
	it('names the one condition that rules out everything', () => {
		const games = [item('Home'), item('Cellar', { locationIds: [2], maxPlayers: 5 })];
		const asked = { players: 7, minutes: 60, locationId: 1 };
		expect(obstacle(games, evening(asked))).toEqual(['players']);
		expect(obstacle(games, evening({ ...asked, players: 4, minutes: 30 }))).toEqual(['minutes']);
		expect(obstacle(games, evening({ ...asked, players: 4, locationId: 3 }))).toEqual(['location']);
	});

	it('names the combination if each condition on its own could be met', () => {
		const games = [
			item('Long for six', { maxPlayers: 6, maxMinutes: 120 }),
			item('Short for four', { maxMinutes: 20 }),
			item('Short for six, elsewhere', { maxPlayers: 6, maxMinutes: 20, locationIds: [2] })
		];
		expect(obstacle(games.slice(0, 2), evening({ players: 6, minutes: 30, locationId: 1 }))).toEqual(['players', 'minutes']);
		expect(obstacle(games.slice(1), evening({ players: 6, minutes: 60, locationId: 1 }))).toEqual(['players', 'location']);
		expect(obstacle(games, evening({ players: 6, minutes: 30, locationId: 1 }))).toEqual(['players', 'minutes', 'location']);
	});

	it('is empty as long as something fits, even with missing details', () => {
		expect(obstacle([item('Unknown', { minPlayers: null, maxPlayers: null })], evening({ players: 7 }))).toEqual([]);
	});

	it('becomes a sentence', () => {
		const asked = { players: 7, minutes: 30, locationId: 1 };
		expect(obstacleText(texts, ['players'], asked, 'Home')).toBe('None of your games is for seven players.');
		expect(obstacleText(texts, ['players'], { ...asked, players: 1 }, 'Home')).toBe('None of your games is for one player.');
		expect(obstacleText(texts, ['minutes'], asked, 'Home')).toBe('None of your games is done in 30 min.');
		expect(obstacleText(texts, ['minutes'], { ...asked, minutes: 60 }, 'Home')).toBe('None of your games is done in 1 hr.');
		expect(obstacleText(texts, ['location'], asked, 'Home')).toBe('None of your games is at “Home”.');
		expect(obstacleText(texts, ['players', 'minutes', 'location'], asked, 'Home')).toBe(
			'None of your games is for seven players, done in 30 min and at “Home”.'
		);
	});
});

describe('reasonText', () => {
	const reason = (game: Candidate, over: Partial<Evening>, lastPlayed: string | null = null) =>
		reasonText(texts, game, evening(over), lastPlayed, TODAY).replaceAll('\u00a0', ' ');

	it('keeps the minutes and their unit on one line', () => {
		expect(reasonText(texts, item('A'), ANY, null, TODAY)).toContain('45\u00a0min');
	});

	it('says what fits and when it was last played', () => {
		expect(reason(item('A'), { players: 4, minutes: 60 }, '2026-09-20')).toBe(
			'Fits four players, up to 45 min. Not played for three months.'
		);
		expect(reason(item('A', { minPlayers: 1 }), { players: 1 }, TODAY)).toBe(
			'Fits one player, up to 45 min. Already played today.'
		);
	});

	it('says if the game is best or not great with this number', () => {
		const game = item('A', { bestPlayers: [4], poorPlayers: [2] });
		expect(reason(game, { players: 4 })).toBe('Best with four, up to 45 min. No play logged yet.');
		expect(reason(game, { players: 2 })).toBe('Not great with two, up to 45 min. No play logged yet.');
	});

	it('names the range if no number was chosen', () => {
		expect(reason(item('A'), {})).toBe('For 2–4 players, up to 45 min. No play logged yet.');
		expect(reason(item('A', { minPlayers: 1, maxPlayers: 1 }), {})).toBe('For 1 player, up to 45 min. No play logged yet.');
	});

	it('claims nothing about details that are missing', () => {
		const unknown = { minPlayers: null, maxPlayers: null };
		expect(reason(item('A', { maxPlayers: null }), { players: 4 })).toBe('Up to 45 min. No play logged yet.');
		expect(reason(item('A', { minMinutes: 45, maxMinutes: null }), { players: 4 })).toBe(
			'Fits four players, from 45 min. No play logged yet.'
		);
		expect(reason(item('A', { ...unknown, maxMinutes: null }), { players: 4 })).toBe('No play logged yet.');
	});

	/** Without any other detail only the last play is left of the reason. */
	const lastPlayed = (last: string | null, playedBefore: boolean | null, today: string) =>
		texts.suggest.reason({ fits: null, range: null, rating: null, minutes: null, last: sinceLastPlay(last, playedBefore, today) });

	it('tells never played from no play logged', () => {
		expect(lastPlayed(null, false, TODAY)).toBe('Never played.');
		expect(lastPlayed(null, true, TODAY)).toBe('No play logged yet.');
		expect(lastPlayed(null, null, TODAY)).toBe('No play logged yet.');
	});

	it.each([
		['2026-12-21', 'Already played today.'],
		['2026-12-19', 'Last played yesterday.'],
		['2026-12-18', 'Last played two days ago.'],
		['2026-12-07', 'Last played 13 days ago.'],
		['2026-12-06', 'Not played for two weeks.'],
		['2026-10-21', 'Not played for eight weeks.'],
		['2026-10-20', 'Not played for two months.'],
		['2026-09-21', 'Not played for two months.'],
		['2025-12-21', 'Not played for eleven months.'],
		['2025-12-20', 'Not played for a year.'],
		['2024-12-21', 'Not played for a year.'],
		['2024-12-20', 'Not played for two years.'],
		['2006-01-01', 'Not played for 20 years.']
	])('last played on %s: %s', (date, text) => {
		expect(lastPlayed(date, true, TODAY)).toBe(text);
	});
});

it('says which detail to check', () => {
	expect(texts.suggest.missing(['players'])).toBe('The number of players is missing here, so have a look at the box.');
	expect(texts.suggest.missing(['minutes'])).toBe('The playing time is missing here, so have a look at the box.');
	expect(texts.suggest.missing(['players', 'minutes'])).toBe(
		'The number of players and the playing time are missing here, so have a look at the box.'
	);
});
