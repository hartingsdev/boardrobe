import { describe, expect, it } from 'vitest';
import { companyText, listedPlay, outcomeText, resultText, tableOutcomeText } from '#lib/games/format.js';
import { rating } from '#lib/games/rating.js';
import { texts } from '../support/texts';

const { count, facts, formats, plays } = texts;

describe('facts as text', () => {
	it('names ranges, single values and open limits', () => {
		expect(facts.players({ min: 2, max: 4 })).toBe('2–4');
		expect(facts.players({ min: 2, max: 2 })).toBe('2');
		expect(facts.players({ min: 2, max: null })).toBe('2+');
		expect(facts.players({ min: null, max: 4 })).toBe('up to 4');
		expect(facts.minutes({ min: 30, max: 45 })).toBe('30–45 min');
		expect(facts.minutes({ min: 45, max: 45 })).toBe('45 min');
		expect(facts.minutes({ min: 30, max: null })).toBe('30+ min');
		expect(facts.minutes({ min: null, max: 45 })).toBe('up to 45 min');
	});

	it('puts the further details into words and leaves out what is unknown', () => {
		expect(facts.style({ mode: 'competitive', feel: ['sociable', 'tense'] })).toBe('Competitive, sociable, tense');
		expect(facts.style({ mode: null, feel: ['thinky'] })).toBe('Thinky');
		expect(facts.style({ mode: null, feel: [] })).toBe('');
		expect(facts.start({ setupMinutes: 0, explainMinutes: 10 })).toBe('0 min to set up, 10 min to explain');
		expect(facts.start({ setupMinutes: null, explainMinutes: null })).toBe('');
		expect(facts.edition({ edition: 'Second Edition', year: 2020 })).toBe('Second Edition, 2020');
		expect(facts.edition({ edition: null, year: 2020 })).toBe('2020');
		expect(facts.edition({ edition: null, year: null })).toBe('');
		expect(facts.bggRating({ rating: 7.75, on: '2026-12-01' })).toBe('7.8, December 2026');
		expect(facts.bggRating({ rating: 7.85, on: null })).toBe((7.85).toFixed(1));
		expect(formats.and(['Anna', 'Ben'])).toBe('Anna and Ben');
	});

	it('says what an expansion changes and which ones a play used', () => {
		const none = { year: null, minPlayers: null, maxPlayers: null, minMinutes: null, maxMinutes: null };
		expect(facts.expansion(none)).toBe('');
		expect(facts.expansion({ ...none, year: 2021, minPlayers: 3, maxPlayers: 8, maxMinutes: 60 })).toBe(
			'2021, 3–8 players, up to 60 min'
		);
		expect(facts.expansion({ ...none, minPlayers: 1, maxPlayers: 1 })).toBe('1 player');
		expect(plays.expansionsUsed(['Cities', 'Leaders'])).toBe('plus Cities and Leaders');
	});

	it('says in words how a play went, with the number of players if it is known', () => {
		const players = (count: number) => Array.from({ length: count }, (_, id) => ({ id, name: `P${id}` }));
		const none = { outcome: null, outcomeReasons: [], guests: [] };
		expect(outcomeText(texts, none)).toBe('');
		expect(outcomeText(texts, { outcome: 'great', outcomeReasons: [] })).toBe('Great');
		const unfit = { outcome: 'didnt_fit', outcomeReasons: ['too_many_players', 'too_long'] } as const;
		expect(outcomeText(texts, { ...unfit, outcomeReasons: [...unfit.outcomeReasons] })).toBe('Didn’t fit, too many players, too long');
		expect(tableOutcomeText(texts, { ...none, players: players(4) })).toBe('');
		expect(tableOutcomeText(texts, { outcome: 'great', outcomeReasons: [], players: players(4), guests: [] })).toBe('4 players: great');
		expect(tableOutcomeText(texts, { outcome: 'okay', outcomeReasons: [], players: players(1), guests: [] })).toBe('1 player: okay');
		expect(tableOutcomeText(texts, { outcome: 'didnt_fit', outcomeReasons: ['wrong_mood'], players: [], guests: [] })).toBe('Didn’t fit, wrong mood');
		// Guests count as players.
		const two = [{ id: 1, name: 'Jonas' }, { id: 2, name: 'Eva' }];
		expect(tableOutcomeText(texts, { outcome: 'great', outcomeReasons: [], players: players(4), guests: two })).toBe('6 players: great');
	});

	it('says who won, or that a cooperative game was won or lost together', () => {
		expect(resultText(texts, { winners: [], won: null })).toBe('');
		expect(resultText(texts, { winners: ['Anna'], won: null })).toBe('Anna won');
		expect(resultText(texts, { winners: ['Anna', 'Ben'], won: null })).toBe('Anna and Ben won');
		expect(resultText(texts, { winners: [], won: true })).toBe('Won together');
		expect(resultText(texts, { winners: [], won: false })).toBe('Lost together');
	});

	it('shortens long lists of names to the first eight, but never hides just one', () => {
		const names = (count: number) => Array.from({ length: count }, (_, index) => `P${index + 1}`);
		const people = (count: number) => names(count).map((name, id) => ({ id, name }));
		const eight = 'P1, P2, P3, P4, P5, P6, P7, P8';
		expect(companyText(texts, { players: people(9), guests: [] })).toBe(`${eight}, P9`);
		expect(companyText(texts, { players: people(10), guests: [] })).toBe(`${eight} and 2 more`);
		// Players and guests are one list.
		expect(companyText(texts, { players: people(5), guests: people(94) })).toBe('P1, P2, P3, P4, P5, P1, P2, P3 and 91 more');
		expect(resultText(texts, { winners: names(9), won: null })).toBe('P1, P2, P3, P4, P5, P6, P7, P8 and P9 won');
		expect(resultText(texts, { winners: names(10), won: null })).toBe(`${eight} and 2 more won`);
		expect(resultText(texts, { winners: names(999), won: null })).toBe(`${eight} and 991 more won`);
	});

	it('hands a list of plays only the names it shows', () => {
		const people = (prefix: string, count: number) => Array.from({ length: count }, (_, id) => ({ id, name: `${prefix}${id}` }));
		const play = {
			id: 1,
			game: { id: 2, title: 'Werewolf' },
			playedOn: '2026-12-20',
			locationId: null,
			locationName: null,
			players: people('Player', 500),
			guests: people('Guest', 499),
			expansions: [],
			note: null,
			outcome: 'great' as const,
			outcomeReasons: [],
			winners: people('Player', 40).map(({ name }) => name),
			won: null
		};
		const listed = listedPlay(texts, play);
		expect(listed).toMatchObject({ id: 1, playedOn: '2026-12-20', tableOutcome: '999 players: great' });
		expect(listed.company).toMatch(/^Player0, .*, Player7 and 991 more$/u);
		expect(listed.result).toMatch(/^Player0, .*, Player7 and 32 more won$/u);
		expect(JSON.stringify(listed)).not.toMatch(/Player8|Guest/u);
	});

	it('names everybody at the table, guests last', () => {
		const players = [{ id: 1, name: 'Anna' }, { id: 2, name: 'Ben' }];
		expect(companyText(texts, { players: [], guests: [] })).toBe('');
		expect(companyText(texts, { players, guests: [] })).toBe('Anna, Ben');
		expect(companyText(texts, { players, guests: [{ id: 1, name: 'Aaron' }] })).toBe('Anna, Ben, Aaron');
	});

	it('counts games and plays, with the singular for one', () => {
		expect([0, 1, 2].map(count.games)).toEqual(['0 games', '1 game', '2 games']);
		expect([0, 1, 2].map(count.plays)).toEqual(['0 plays', '1 play', '2 plays']);
	});

	it('writes “unknown” where nothing is known', () => {
		expect(facts.players({ min: null, max: null })).toBe('unknown');
		expect(facts.minutes({ min: null, max: null })).toBe('unknown');
	});

	it('sums up players and time for the line below the poster', () => {
		const none = { minPlayers: null, maxPlayers: null, minMinutes: null, maxMinutes: null };
		expect(facts.short({ ...none, minPlayers: 2, maxPlayers: 4, maxMinutes: 45, minMinutes: 30 })).toBe('2–4\u00a0players, 30–45\u00a0min');
		expect(facts.short({ ...none, minPlayers: 2, maxPlayers: 4 })).toBe('2–4\u00a0players, time\u00a0unknown');
		expect(facts.short({ ...none, minMinutes: 45, maxMinutes: 45 })).toBe('Players unknown, 45\u00a0min');
		expect(facts.short({ ...none, minPlayers: 2, maxMinutes: 45 })).toBe('2+\u00a0players, up\u00a0to\u00a045\u00a0min');
		expect(facts.short({ ...none, minPlayers: 1, minMinutes: 30 })).toBe('1+\u00a0players, 30+\u00a0min');
		expect(facts.short({ ...none, maxPlayers: 1 })).toBe('up\u00a0to\u00a01\u00a0player, time\u00a0unknown');
		expect(facts.short(none)).toBe('Players and time unknown');
		expect(facts.short({ ...none, minPlayers: 1, maxPlayers: 1, maxMinutes: 20 })).toBe('1\u00a0player, up\u00a0to\u00a020\u00a0min');
		expect(facts.short({ ...none, minPlayers: 1, maxPlayers: 4, maxMinutes: 20 })).toBe('1–4\u00a0players, up\u00a0to\u00a020\u00a0min');
	});

	describe('recommendation below the poster', () => {
		const game = { bestPlayers: [3, 4], poorPlayers: [1, 8] };
		const advice = (lists: typeof game, players: number) => {
			const known = rating(lists, players);
			return known ? facts.advice({ rating: known, players }) : '';
		};

		it('names “best” and “not great” with the group', () => {
			expect(advice(game, 3)).toBe('Best with three');
			expect(advice(game, 4)).toBe('Best with four');
			expect(advice({ bestPlayers: [5], poorPlayers: [] }, 5)).toBe('Best with five');
			expect(advice({ bestPlayers: [], poorPlayers: [5] }, 5)).toBe('Not great with five');
			expect(advice(game, 1)).toBe('Not great alone');
			expect(advice({ bestPlayers: [2], poorPlayers: [] }, 2)).toBe('Best with two');
			expect(advice({ bestPlayers: [6], poorPlayers: [7] }, 6)).toBe('Best with six');
			expect(advice({ bestPlayers: [6], poorPlayers: [7] }, 7)).toBe('Not great with seven');
		});

		it('says nothing if the number is in neither list, no player count is chosen or there is no group', () => {
			expect(advice(game, 2)).toBe('');
			expect(advice(game, 0)).toBe('');
			expect(advice({ bestPlayers: [], poorPlayers: [] }, 3)).toBe('');
			expect(advice({ bestPlayers: [8], poorPlayers: [] }, 8)).toBe('');
		});
	});

	describe('recommendation in the details', () => {
		it('names “best with” and “not great with” with all numbers', () => {
			expect(facts.recommendation({ bestPlayers: [3, 4], poorPlayers: [2] })).toBe('Best with 3 or 4, not great with 2');
			expect(facts.recommendation({ bestPlayers: [3], poorPlayers: [] })).toBe('Best with 3');
			expect(facts.recommendation({ bestPlayers: [], poorPlayers: [1, 2, 8] })).toBe('Not great with 1, 2 or 8');
			expect(facts.recommendation({ bestPlayers: [2, 3, 4], poorPlayers: [6, 7] })).toBe(
				'Best with 2, 3 or 4, not great with 6 or 7'
			);
		});

		it('is empty if nothing is known', () => {
			expect(facts.recommendation({ bestPlayers: [], poorPlayers: [] })).toBe('');
		});
	});

});
