import { describe, expect, it } from 'vitest';
import {
	bggText,
	complexityText,
	dayText,
	editionText,
	expansionFacts,
	gamesText,
	minutesText,
	namesText,
	outcomeText,
	peopleText,
	playersText,
	playsText,
	plusText,
	ratingText,
	recommendationText,
	shortFacts,
	startText,
	styleText,
	tableOutcomeText
} from '#lib/games/format.js';

describe('facts as text', () => {
	it('names ranges, single values and open limits', () => {
		expect(playersText(2, 4)).toBe('2–4');
		expect(playersText(2, 2)).toBe('2');
		expect(playersText(2, null)).toBe('2+');
		expect(playersText(null, 4)).toBe('up to 4');
		expect(minutesText(30, 45)).toBe('30–45 min');
		expect(minutesText(45, 45)).toBe('45 min');
		expect(minutesText(30, null)).toBe('30+ min');
		expect(minutesText(null, 45)).toBe('up to 45 min');
	});

	it('puts the further details into words and leaves out what is unknown', () => {
		expect(complexityText({ complexity: 'medium', weight: 2.27 })).toBe('Medium, 2.27 of 5');
		expect(complexityText({ complexity: 'light', weight: null })).toBe('Light');
		expect(complexityText({ complexity: null, weight: null })).toBe('unknown');
		expect(styleText({ mode: 'competitive', feel: ['sociable', 'tense'] })).toBe('Competitive, sociable, tense');
		expect(styleText({ mode: null, feel: ['thinky'] })).toBe('Thinky');
		expect(styleText({ mode: null, feel: [] })).toBe('');
		expect(startText({ setupMinutes: 0, explainMinutes: 10 })).toBe('0 min to set up, 10 min to explain');
		expect(startText({ setupMinutes: null, explainMinutes: null })).toBe('');
		expect(editionText({ edition: 'Second Edition', year: 2020 })).toBe('Second Edition, 2020');
		expect(editionText({ edition: null, year: 2020 })).toBe('2020');
		expect(editionText({ edition: null, year: null })).toBe('');
		expect(bggText({ bggRating: 7.75, bggRatedOn: '2026-12-01' })).toBe('7.8, December 2026');
		expect(bggText({ bggRating: null, bggRatedOn: null })).toBe('');
		expect(namesText(['Anna', 'Ben'])).toBe('Anna and Ben');
	});

	it('says what an expansion changes and which ones a play used', () => {
		const none = { year: null, minPlayers: null, maxPlayers: null, minMinutes: null, maxMinutes: null };
		expect(expansionFacts(none)).toBe('');
		expect(expansionFacts({ ...none, year: 2021, minPlayers: 3, maxPlayers: 8, maxMinutes: 60 })).toBe(
			'2021, 3–8 players, up to 60 min'
		);
		expect(expansionFacts({ ...none, minPlayers: 1, maxPlayers: 1 })).toBe('1 player');
		expect(plusText({ expansions: [] })).toBe('');
		expect(plusText({ expansions: [{ id: 1, name: 'Cities' }, { id: null, name: 'Leaders' }] })).toBe('plus Cities and Leaders');
	});

	it('says in words how a play went, with the number of players if it is known', () => {
		const players = (count: number) => Array.from({ length: count }, (_, id) => ({ id, name: `P${id}` }));
		const none = { outcome: null, outcomeReasons: [] };
		expect(outcomeText(none)).toBe('');
		expect(outcomeText({ outcome: 'great', outcomeReasons: [] })).toBe('Great');
		const unfit = { outcome: 'didnt_fit', outcomeReasons: ['too_many_players', 'too_long'] } as const;
		expect(outcomeText({ ...unfit, outcomeReasons: [...unfit.outcomeReasons] })).toBe('Didn’t fit, too many players, too long');
		expect(tableOutcomeText({ ...none, players: players(4) })).toBe('');
		expect(tableOutcomeText({ outcome: 'great', outcomeReasons: [], players: players(4) })).toBe('4 players: great');
		expect(tableOutcomeText({ outcome: 'okay', outcomeReasons: [], players: players(1) })).toBe('1 player: okay');
		expect(tableOutcomeText({ outcome: 'didnt_fit', outcomeReasons: ['wrong_mood'], players: [] })).toBe('Didn’t fit, wrong mood');
	});

	it('counts games and plays, with the singular for one', () => {
		expect([0, 1, 2].map(gamesText)).toEqual(['0 games', '1 game', '2 games']);
		expect([0, 1, 2].map(playsText)).toEqual(['0 plays', '1 play', '2 plays']);
	});

	it('writes “unknown” where nothing is known', () => {
		expect(playersText(null, null)).toBe('unknown');
		expect(minutesText(null, null)).toBe('unknown');
	});

	it('sums up players and time for the line below the poster', () => {
		const none = { minPlayers: null, maxPlayers: null, minMinutes: null, maxMinutes: null };
		expect(shortFacts({ ...none, minPlayers: 2, maxPlayers: 4, maxMinutes: 45, minMinutes: 30 })).toBe('2–4\u00a0players, 30–45\u00a0min');
		expect(shortFacts({ ...none, minPlayers: 2, maxPlayers: 4 })).toBe('2–4\u00a0players, time\u00a0unknown');
		expect(shortFacts({ ...none, minMinutes: 45, maxMinutes: 45 })).toBe('Players unknown, 45\u00a0min');
		expect(shortFacts({ ...none, minPlayers: 2, maxMinutes: 45 })).toBe('2+\u00a0players, up\u00a0to\u00a045\u00a0min');
		expect(shortFacts({ ...none, minPlayers: 1, minMinutes: 30 })).toBe('1+\u00a0players, 30+\u00a0min');
		expect(shortFacts({ ...none, maxPlayers: 1 })).toBe('up\u00a0to\u00a01\u00a0player, time\u00a0unknown');
		expect(shortFacts(none)).toBe('Players and time unknown');
		expect(shortFacts({ ...none, minPlayers: 1, maxPlayers: 1, maxMinutes: 20 })).toBe('1\u00a0player, up\u00a0to\u00a020\u00a0min');
		expect(shortFacts({ ...none, minPlayers: 1, maxPlayers: 4, maxMinutes: 20 })).toBe('1–4\u00a0players, up\u00a0to\u00a020\u00a0min');
	});

	describe('recommendation below the poster', () => {
		const game = { bestPlayers: [3, 4], poorPlayers: [1, 8] };

		it('names “best” and “not great” with the group', () => {
			expect(ratingText(game, 3)).toBe('Best with three');
			expect(ratingText(game, 4)).toBe('Best with four');
			expect(ratingText({ bestPlayers: [5], poorPlayers: [] }, 5)).toBe('Best with five');
			expect(ratingText({ bestPlayers: [], poorPlayers: [5] }, 5)).toBe('Not great with five');
			expect(ratingText(game, 1)).toBe('Not great alone');
			expect(ratingText({ bestPlayers: [2], poorPlayers: [] }, 2)).toBe('Best with two');
			expect(ratingText({ bestPlayers: [6], poorPlayers: [7] }, 6)).toBe('Best with six');
			expect(ratingText({ bestPlayers: [6], poorPlayers: [7] }, 7)).toBe('Not great with seven');
		});

		it('says nothing if the number is in neither list, no player count is chosen or there is no group', () => {
			expect(ratingText(game, 2)).toBe('');
			expect(ratingText(game, 0)).toBe('');
			expect(ratingText({ bestPlayers: [], poorPlayers: [] }, 3)).toBe('');
			expect(ratingText({ bestPlayers: [8], poorPlayers: [] }, 8)).toBe('');
		});
	});

	describe('recommendation in the details', () => {
		it('names “best with” and “not great with” with all numbers', () => {
			expect(recommendationText({ bestPlayers: [3, 4], poorPlayers: [2] })).toBe('best with 3 or 4, not great with 2');
			expect(recommendationText({ bestPlayers: [3], poorPlayers: [] })).toBe('best with 3');
			expect(recommendationText({ bestPlayers: [], poorPlayers: [1, 2, 8] })).toBe('not great with 1, 2 or 8');
			expect(recommendationText({ bestPlayers: [2, 3, 4], poorPlayers: [6, 7] })).toBe(
				'best with 2, 3 or 4, not great with 6 or 7'
			);
		});

		it('is empty if nothing is known', () => {
			expect(recommendationText({ bestPlayers: [], poorPlayers: [] })).toBe('');
		});
	});

	describe('players in the details', () => {
		const people = (min: number | null, max: number | null, bestPlayers: number[] = [], poorPlayers: number[] = []) =>
			peopleText({ minPlayers: min, maxPlayers: max, bestPlayers, poorPlayers });

		it('names player count and recommendation together', () => {
			expect(people(2, 4, [3, 4], [2])).toBe('2–4, best with 3 or 4, not great with 2');
			expect(people(2, 4)).toBe('2–4');
			expect(people(2, null, [3])).toBe('2+, best with 3');
		});

		it('writes “unknown” only if nothing at all is known about the players', () => {
			expect(people(null, null)).toBe('unknown');
		});

		it('leaves out “unknown” if there is a recommendation, even without a player count', () => {
			expect(people(null, null, [3])).toBe('best with 3');
			expect(people(null, null, [], [1, 2])).toBe('not great with 1 or 2');
			expect(people(null, null, [3, 4], [2])).toBe('best with 3 or 4, not great with 2');
		});
	});

	it('writes days in British English and independently of the time zone', () => {
		expect(dayText('2026-12-01')).toBe('1 Dec 2026');
	});
});
