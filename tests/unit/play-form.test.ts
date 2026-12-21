import { beforeEach, describe, expect, it } from 'vitest';
import { asksTogether, ELSEWHERE, isStoredAs, isUnchanged, KEEP, playFromForm, playValues, reseat, seat, type PlayFormValues } from '#lib/games/play-form.js';
import type { PlayInput } from '#lib/shared/types.js';
import { createGame } from '#lib/server/domain/games.js';
import { createLocation, deleteLocation, renameLocation } from '#lib/server/domain/locations.js';
import { createExpansion, deleteExpansion } from '#lib/server/domain/expansions.js';
import { createPlay, listPlays, updatePlay } from '#lib/server/domain/plays.js';
import { expectDomainError } from '../support/domain';
import { testDb } from '../support/db';

const NOW = new Date('2026-12-18T12:00:00Z');

function data(...values: [string, string][]) {
	const form = new FormData();
	for (const [name, value] of values) form.append(name, value);
	return form;
}

describe('playFromForm', () => {
	it('reads all fields', () => {
		expect(
			playFromForm(
				data(
					['gameId', '7'],
					['playedOn', '2026-12-18'],
					['locationId', '3'],
					['playerIds', '1'],
					['playerIds', '2'],
					['newPlayers', ' Eva '],
					['newPlayers', ''],
					['guests', ' Jonas '],
					['guests', ''],
					['expansionIds', '4'],
					['expansionIds', '5'],
					['note', ' Line 1\r\nLine 2 '],
					['outcome', 'didnt_fit'],
					['outcomeReasons', 'too_long'],
					['outcomeReasons', 'wrong_mood'],
					['winners', 'Eva'],
					['winners', ' Jonas '],
					['won', 'no'],
					['requestId', 'abcdefgh']
				)
			)
		).toEqual({
			gameId: 7,
			playedOn: '2026-12-18',
			locationId: 3,
			playerIds: [1, 2],
			newPlayers: ['Eva'],
			guests: ['Jonas'],
			expansionIds: [4, 5],
			note: 'Line 1\nLine 2',
			outcome: 'didnt_fit',
			outcomeReasons: ['too_long', 'wrong_mood'],
			winners: ['Eva', 'Jonas'],
			won: false,
			requestId: 'abcdefgh'
		});
	});

	it('leaves out an unchanged location and clears it on request', () => {
		expect(playFromForm(data(['locationId', KEEP]))).not.toHaveProperty('locationId');
		expect(playFromForm(data(['locationId', '']))).toMatchObject({ locationId: null, note: null });
		const elsewhere = playFromForm(data(['locationId', ELSEWHERE], ['locationName', ' At Alex’s ']));
		expect(elsewhere).toMatchObject({ locationName: 'At Alex’s' });
		expect(elsewhere).not.toHaveProperty('locationId');
		// Nothing pressed: no answer, also when changing a play that had one.
		expect(playFromForm(data())).toMatchObject({ outcome: null, outcomeReasons: [], winners: [], won: null });
		expect(playFromForm(data(['won', 'yes']))).toMatchObject({ won: true });
		expect(playFromForm(data(['requestId', '']))).not.toHaveProperty('requestId');
	});
});

describe('with the domain logic', () => {
	let fx: ReturnType<typeof testDb>;
	let home: number;
	let game: number;
	beforeEach(() => {
		fx = testDb();
		home = createLocation(fx.db, fx.a, 'Home');
		game = createGame(fx.db, fx.a, { title: 'Azul', locationId: home }).id;
	});

	it('reports a missing game at the field', () => {
		expectDomainError(
			() => createPlay(fx.db, fx.a, playFromForm(data(['gameId', ''], ['playedOn', '2026-12-18'])), NOW),
			'invalid',
			'gameId'
		);
	});

	it('keeps the name of a deleted location', () => {
		const away = createLocation(fx.db, fx.a, 'Cabin');
		const play = createPlay(fx.db, fx.a, { gameId: game, locationId: away }, NOW);
		deleteLocation(fx.db, fx.a, away);
		const { requestId: _, ...patch } = playFromForm(data(['gameId', String(game)], ['playedOn', '2026-12-17'], ['locationId', KEEP]));
		expect(updatePlay(fx.db, fx.a, play.id, patch, NOW)).toMatchObject({ playedOn: '2026-12-17', locationName: 'Cabin' });
	});

	it('fills in the expansions still there and recognises whether the saved ones match', () => {
		const [one, two] = ['One', 'Two'].map((name) => createExpansion(fx.db, fx.a, game, { name }).id);
		const input = { gameId: game, expansionIds: [one, two] };
		createPlay(fx.db, fx.a, input, NOW);
		const play = listPlays(fx.db, fx.a, {})[0];
		expect(isStoredAs(play, { gameId: game, expansionIds: [two, one] })).toBe(true);
		expect(isStoredAs(play, { gameId: game, expansionIds: [one] })).toBe(false);
		expect(isStoredAs(play, { gameId: game })).toBe(false);
		deleteExpansion(fx.db, fx.a, one);
		expect(playValues(listPlays(fx.db, fx.a, {})[0]).expansionIds).toEqual([two]);
	});

	it('recognises whether the saved play matches the input', () => {
		const input: PlayInput = {
			gameId: game,
			playedOn: '2026-12-18',
			locationId: home,
			playerIds: [],
			newPlayers: ['Anna', 'anna', 'Ben'],
			note: null,
			requestId: 'abcdefgh'
		};
		const play = createPlay(fx.db, fx.a, input, NOW);
		expect(isStoredAs(play, input)).toBe(true);
		const [anna, ben] = play.players;
		expect(isStoredAs(play, { ...input, playerIds: [anna.id], newPlayers: ['BEN'] })).toBe(true);
		renameLocation(fx.db, fx.a, home, 'House');
		expect(isStoredAs(play, input)).toBe(true);
		const changes: Partial<PlayInput>[] = [
			{ gameId: game + 1 },
			{ playedOn: '2026-12-17' },
			{ locationId: null },
			{ note: 'Rematch' },
			{ newPlayers: ['Anna'] },
			{ newPlayers: ['Anna', 'Ben', 'Cem'] },
			{ playerIds: [anna.id, ben.id, 999], newPlayers: [] }
		];
		for (const change of changes) {
			expect(isStoredAs(play, { ...input, ...change }), JSON.stringify(change)).toBe(false);
		}
	});

	it('recognises whether the saved answer matches the input and fills the form with it', () => {
		const input: PlayInput = { gameId: game, outcome: 'didnt_fit', outcomeReasons: ['too_long', 'wrong_group'] };
		const play = createPlay(fx.db, fx.a, input, NOW);
		expect(isStoredAs(play, input)).toBe(true);
		expect(isStoredAs(play, { ...input, outcomeReasons: ['too_long'] })).toBe(false);
		expect(isStoredAs(play, { gameId: game, outcome: 'great' })).toBe(false);
		expect(isStoredAs(play, { gameId: game })).toBe(false);
		expect(playValues(play)).toMatchObject({ outcome: 'didnt_fit', outcomeReasons: ['wrong_group', 'too_long'] });
	});

	it('keeps guests apart from players, in the form and when comparing', () => {
		const input: PlayInput = { gameId: game, newPlayers: ['Anna'], guests: ['Jonas', 'ANNA', 'Eva'] };
		const play = createPlay(fx.db, fx.a, input, NOW);
		expect(playValues(play).company).toEqual([
			{ id: play.players[0].id, name: 'Anna', join: false, won: false },
			{ id: null, name: 'Jonas', join: false, won: false },
			{ id: null, name: 'Eva', join: false, won: false }
		]);
		expect(isStoredAs(play, input)).toBe(true);
		for (const guests of [['Jonas'], ['Jonas', 'Eva', 'Cem'], []]) {
			expect(isStoredAs(play, { ...input, guests }), JSON.stringify(guests)).toBe(false);
		}
	});

	it('fills in who won and recognises whether the saved winners match', () => {
		const input: PlayInput = { gameId: game, newPlayers: ['Anna'], guests: ['Jonas'], winners: ['jonas'], won: null };
		const play = createPlay(fx.db, fx.a, input, NOW);
		expect(playValues(play).company.map(({ name, won }) => [name, won])).toEqual([['Anna', false], ['Jonas', true]]);
		expect(isStoredAs(play, input)).toBe(true);
		for (const winners of [[], ['Anna'], ['Anna', 'Jonas']]) expect(isStoredAs(play, { ...input, winners })).toBe(false);
		const coop = createGame(fx.db, fx.a, { title: 'Pandemic', locationId: home, mode: 'cooperative' }).id;
		const lost = createPlay(fx.db, fx.a, { gameId: coop, won: false }, NOW);
		expect(playValues(lost).won).toBe('no');
		expect(isStoredAs(lost, { gameId: coop, won: false })).toBe(true);
		for (const won of [true, null, undefined]) expect(isStoredAs(lost, { gameId: coop, won })).toBe(false);
	});

	it('asks by the mode of the game, but for a recorded result in the way it was recorded', () => {
		const coop = { id: game + 1, mode: 'cooperative' as const };
		const other = { id: game, mode: null };
		expect([asksTogether(undefined), asksTogether(other), asksTogether(coop)]).toEqual([false, false, true]);
		const play = createPlay(fx.db, fx.a, { gameId: game, guests: ['Eva'], winners: ['Eva'] }, NOW);
		expect(asksTogether({ ...other, mode: 'cooperative' }, play)).toBe(false);
		expect(asksTogether(coop, play)).toBe(true);
		expect(asksTogether(other, { ...play, winners: [], won: false })).toBe(true);
		expect(asksTogether({ ...other, mode: 'cooperative' }, { ...play, winners: [] })).toBe(true);
	});

	it('fills the form from a play', () => {
		const play = createPlay(fx.db, fx.a, { gameId: game, newPlayers: ['Anna'], note: 'Close' }, NOW);
		const values = playValues(play);
		expect(values).toEqual({
			gameId: String(game),
			playedOn: '2026-12-18',
			locationId: KEEP,
			place: '',
			company: [{ id: play.players[0].id, name: 'Anna', join: false, won: false }],
			expansionIds: [],
			pending: '',
			note: 'Close',
			outcome: '',
			outcomeReasons: [],
			won: '',
			requestId: ''
		});
		expect(playValues({ ...play, locationId: null, locationName: null }).locationId).toBe('');
	});
});

describe('seat', () => {
	it('takes the first of two people whose names count as the same', () => {
		const twins = [{ id: 1, name: 'Anna' }, { id: 2, name: 'ANNA' }];
		expect(seat(['anna'], [], twins)).toEqual([{ id: 1, name: 'Anna', join: false, won: false }]);
		const before = [{ id: null, name: 'Eva', join: true, won: true }, { id: null, name: 'EVA', join: false, won: false }];
		expect(seat(['eva'], before, [])).toEqual([before[0]]);
	});

	const players = [{ id: 1, name: 'Anna' }, { id: 2, name: 'Ben' }];
	const guest = (name: string, join = false) => ({ id: null, name, join, won: false });

	it('takes players by their name and everybody else as a guest, each once', () => {
		expect(seat(['Eva', ' anna ', 'eva', ' '], [], players)).toEqual([guest('Eva'), { id: 1, name: 'Anna', join: false, won: false }]);
	});

	it('keeps what was decided before, and forgets it with the person', () => {
		expect(seat(['Eva', 'Finn'], [guest('Eva', true)], players)).toEqual([guest('Eva', true), guest('Finn')]);
		expect(seat(['Eva'], seat([], [guest('Eva', true)], players), players)).toEqual([guest('Eva')]);
	});

	it('whoever won stays the winner under a new name, and no longer if taken out', () => {
		const old = [{ id: 1, name: 'Annika', join: false, won: true }, { ...guest('Eva'), won: true }];
		expect(reseat(old, players).map(({ name, won }) => [name, won])).toEqual([['Anna', true], ['Eva', true]]);
		expect(seat(['Anna', 'Eva'], seat(['Eva'], reseat(old, players), players), players).map(({ won }) => won)).toEqual([false, true]);
	});

	it('brings an old draft up to date', () => {
		const old = [{ id: 1, name: 'Annika', join: false, won: false }, { id: 9, name: 'Deleted', join: false, won: false }, guest('Ben', true), guest('Eva', true)];
		expect(reseat(old, players)).toEqual([
			{ id: 1, name: 'Anna', join: false, won: false },
			{ id: 2, name: 'Ben', join: false, won: false },
			guest('Eva', true)
		]);
	});
});

describe('isUnchanged', () => {
	const anna = { id: 1, name: 'Anna', join: false, won: false };
	const jonas = { id: null, name: 'Jonas', join: false, won: false };
	const base: PlayFormValues = {
		won: '', outcome: 'didnt_fit', outcomeReasons: ['too_long', 'wrong_mood'],
		gameId: '1', playedOn: '2026-12-18', locationId: '2', place: '', company: [anna, jonas], expansionIds: [3, 4], pending: '', note: '', requestId: ''
	};
	it('overlooks request id, order and whitespace', () => {
		const same = { ...base, requestId: 'abcdefgh', outcomeReasons: ['wrong_mood' as const, 'too_long' as const], company: [jonas, anna], expansionIds: [4, 3], pending: ' ' };
		expect(isUnchanged(same, base)).toBe(true);
	});
	it.each([
		[{ gameId: '2' }], [{ playedOn: '2026-12-17' }], [{ locationId: '' }], [{ company: [anna] }],
		[{ company: [anna, jonas, { ...jonas, name: 'Eva' }] }], [{ company: [anna, { ...jonas, join: true }] }], [{ pending: 'Eva' }], [{ note: 'Close' }], [{ expansionIds: [3] }], [{ locationId: ELSEWHERE, place: 'Alex' }],
		[{ company: [anna, { ...jonas, won: true }] }], [{ won: 'no' as const }],
		[{ outcome: 'okay' as const }], [{ outcomeReasons: ['too_long' as const] }]
	])('recognises %o', (change) => {
		expect(isUnchanged({ ...base, ...change }, base)).toBe(false);
	});
});
