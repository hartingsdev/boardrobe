import { formats } from './formats.js';

// Wording of the facts about a game. Whatever is unknown is `null`, a list without entries is empty.
interface Range {
	min: number | null;
	max: number | null;
}
interface Facts {
	minPlayers: number | null;
	maxPlayers: number | null;
	minMinutes: number | null;
	maxMinutes: number | null;
}

/** “2–4”, “2+” or “up to 4”; `null` if nothing is known. */
export function range({ min, max }: Range): string | null {
	if (min === null && max === null) return null;
	if (max === null) return `${min}+`;
	if (min === null) return `up to ${max}`;
	return min === max ? String(min) : `${min}–${max}`;
}
/** “2–4 players”; `null` if nothing is known. */
export function playersRange(players: Range): string | null {
	const text = range(players);
	return text && `${text} ${players.max === 1 ? 'player' : 'players'}`;
}
const minutesRange = (minutes: Range): string | null => {
	const text = range(minutes);
	return text && `${text} min`;
};
const listed = (parts: (string | number | null | false | undefined)[]) => parts.filter(Boolean).join(', ');
const whole = (part: string) => part.replaceAll(' ', '\u00a0');

export const count = {
	games: (count: number) => (count === 1 ? '1 game' : `${count} games`),
	plays: (count: number) => (count === 1 ? '1 play' : `${count} plays`)
};

const complexity = { light: 'Light', medium: 'Medium', heavy: 'Heavy' };
const mode = { competitive: 'Competitive', cooperative: 'Cooperative', teams: 'Teams' };
const feel = { sociable: 'Sociable', thinky: 'Thinky', relaxed: 'Relaxed', tense: 'Tense' };
/** Inside a line the words are in lower case. */
const inLine = {
	mode: { competitive: 'competitive', cooperative: 'cooperative', teams: 'teams' },
	feel: { sociable: 'sociable', thinky: 'thinky', relaxed: 'relaxed', tense: 'tense' }
};

const GROUP: Record<number, string> = {
	1: 'alone',
	2: 'with two',
	3: 'with three',
	4: 'with four',
	5: 'with five',
	6: 'with six',
	7: 'with seven'
};

/** “Best with five” or “Not great with five” for a number of players; empty beyond the numbers on offer. */
export const advice = ({ rating, players }: { rating: 'best' | 'poor'; players: number }) =>
	GROUP[players] ? `${rating === 'best' ? 'Best' : 'Not great'} ${GROUP[players]}` : '';

export const facts = {
	unknown: 'unknown',
	complexity,
	mode,
	feel,
	players: (players: Range) => range(players) ?? 'unknown',
	minutes: (minutes: Range) => minutesRange(minutes) ?? 'unknown',
	/**
	 * Players and time in one line, for the collection: “2–4 players, 45 min”. The line should only break between the two.
	 * “Players unknown” keeps an ordinary space: with larger text it could be too wide for a tile and would then break in
	 * the middle of a word.
	 */
	short: ({ minPlayers, maxPlayers, minMinutes, maxMinutes }: Facts) => {
		const players = playersRange({ min: minPlayers, max: maxPlayers });
		const minutes = minutesRange({ min: minMinutes, max: maxMinutes });
		if (players === null && minutes === null) return 'Players and time unknown';
		return `${players === null ? 'Players unknown' : whole(players)}, ${whole(minutes ?? 'time unknown')}`;
	},
	advice,
	/** “Best with 3 or 4, not great with 2”; empty if nothing is known. */
	recommendation: ({ bestPlayers, poorPlayers }: { bestPlayers: number[]; poorPlayers: number[] }) => {
		const poor = poorPlayers.length > 0 && `with ${formats.or(poorPlayers)}`;
		if (bestPlayers.length === 0) return poor ? `Not great ${poor}` : '';
		return `Best with ${formats.or(bestPlayers)}${poor ? `, not great ${poor}` : ''}`;
	},
	/** “Competitive, sociable, tense”; empty if nothing is known. */
	style: (game: { mode: keyof typeof mode | null; feel: (keyof typeof feel)[] }) => {
		const [first, ...others] = game.feel;
		if (game.mode) return listed([mode[game.mode], ...game.feel.map((entry) => inLine.feel[entry])]);
		return first ? listed([feel[first], ...others.map((entry) => inLine.feel[entry])]) : '';
	},
	/** “5 min to set up, 10 min to explain”; empty if nothing is known. */
	start: ({ setupMinutes, explainMinutes }: { setupMinutes: number | null; explainMinutes: number | null }) =>
		listed([
			setupMinutes !== null && `${setupMinutes} min to set up`,
			explainMinutes !== null && `${explainMinutes} min to explain`
		]),
	/** “Second Edition, 2020” */
	edition: ({ edition, year }: { edition: string | null; year: number | null }) => listed([edition, year]),
	weight: (weight: number) => `${formats.number(weight)} of 5`,
	age: (years: number) => `From ${years}`,
	/** “7.8, December 2026”: the rating and when it was looked up. */
	bggRating: ({ rating, on }: { rating: number; on: string | null }) =>
		listed([formats.rating(rating), on && formats.month(on)]),
	/** “2021, 3–8 players, up to 60 min”: year and what the expansion changes; empty if nothing is known. */
	expansion: ({ year, minPlayers, maxPlayers, minMinutes, maxMinutes }: Facts & { year: number | null }) =>
		listed([
			year,
			playersRange({ min: minPlayers, max: maxPlayers }),
			minutesRange({ min: minMinutes, max: maxMinutes })
		])
};

const PLAYER_QUESTION = 'How many players?';
const MINUTE_QUESTION = 'How much time do you have?';
export const minuteChoice = (minutes: number) =>
	({ 0: 'Any', 60: '1 hr', 120: '2 hrs' })[minutes] ?? `${minutes} min`;

/** The collection. */
export const games = {
	title: 'Games',
	add: 'Add game',
	search: 'Search games',
	searchPlaceholder: 'Search',
	askPlayers: PLAYER_QUESTION,
	askMinutes: MINUTE_QUESTION,
	/** The choices of the filters; 0 is “any”. */
	playerChoice: (players: number) => (players === 0 ? 'Any' : String(players)),
	minuteChoice,
	/** The same in a list without its question beside it. */
	playerChoiceAlone: (players: number) =>
		players === 0 ? 'Any players' : players === 1 ? '1 player' : `${players} players`,
	minuteChoiceAlone: (minutes: number) => (minutes === 0 ? 'Any time' : minuteChoice(minutes)),
	onlyAt: (location: string) => `Only ${location}`,
	matches: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
	/** The same, read out by a screen reader, if the titles are only similar; `onlySimilar` is what can be seen. */
	similarMatches: (count: number) => `No exact match, ${count === 1 ? '1 similar title' : `${count} similar titles`}`,
	shelves: {
		short: 'Up to 30 min',
		medium: '30 to 60 min',
		long: 'Over 1 hour',
		unknown: 'Missing details',
		similar: 'Similar titles'
	},
	/** Above the shelf `similar`. */
	onlySimilar: (text: string) => `No exact match for “${text}”.`,
	elsewhere: (locations: string[]) => `Location: ${locations.join(', ')}`,
	noMatchTitle: 'No game fits',
	noMatchText: 'Change the players, time or search.',
	/** The text finds titles, but the other filters leave none of them. */
	hiddenTitle: 'Hidden by the filters',
	hiddenText: (text: string, count: number) =>
		count === 1
			? `1 title contains “${text}” but doesn’t fit the other filters.`
			: `${count} titles contain “${text}” but don’t fit the other filters.`,
	hiddenSimilarText: (text: string, count: number) =>
		`No exact match for “${text}”. ` +
		(count === 1 ? '1 similar title doesn’t fit the other filters.' : `${count} similar titles don’t fit the other filters.`),
	addSearched: (title: string) => `Add “${title}”`,
	resetFilters: 'Reset filters',
	emptyTitle: 'Nothing on the shelf yet',
	emptyText: 'Title and location are enough, you can add everything else later.',
	noLocationTitle: 'Add a location first',
	noLocationText: 'That is the place where your shelf stands, for example “Home”. You can add more later.',
	locationName: 'Name of the location',
	addLocation: 'Add location'
};

/** The page of one game. */
export const game = {
	players: 'Players',
	playingTime: 'Playing time',
	complexity: 'Complexity',
	recommended: 'Recommended player count',
	categories: 'Categories',
	tags: 'Tags',
	style: 'How it plays',
	start: 'Getting started',
	explainers: 'Can explain it',
	age: 'Age',
	edition: 'Edition',
	bggRating: 'BGG rating',
	links: 'Links',
	rules: 'Rules',
	rulesOf: (expansion: string) => `Rules: ${expansion}`,
	editOf: (expansion: string) => `Edit: ${expansion}`,

	estimatedMark: '(estimated)',
	estimatedNote: '* estimated',
	looksRight: 'Looks right',
	/** `facts` are the labels above, for example “Players” and “Tags”. */
	looksRightFacts: (facts: string[]) => `Looks right: ${facts.join(', ')}`,
	factsConfirmed: (facts: string[]) => `${facts.join(', ')}: confirmed.`,

	archived: 'In the archive, no longer on the shelf.',
	about: 'About',
	expansions: 'Expansions',
	noExpansions: 'None',
	addExpansion: 'Add expansion',
	plays: 'Plays',
	latestPlays: 'Latest plays',
	played: ({ count: plays, rank, of }: { count: number; rank: number; of: number }) =>
		`${count.plays(plays)}, rank ${rank} of ${of}`,
	neverPlayed: 'Never',
	playedBefore: 'Before the app, no play logged yet',
	noPlay: 'No play logged yet',
	locations: (count: number) => (count > 1 ? 'Locations' : 'Location'),
	nowAt: ({ title, location }: { title: string; location: string }) => `“${title}” is now at ${location}`,
	noLongerAt: ({ title, location }: { title: string; location: string }) => `“${title}” is no longer at ${location}`
};
