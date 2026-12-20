import { beforeEach, describe, expect, it } from 'vitest';
import { adoptNames, ELSEWHERE, isStoredAs, isUnchanged, KEEP, playFromForm, playValues, type PlayFormValues } from '#lib/games/play-form.js';
import type { PlayInput } from '#lib/games/types.js';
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
					['guestCount', '2'],
					['expansionIds', '4'],
					['expansionIds', '5'],
					['note', ' Line 1\r\nLine 2 '],
					['outcome', 'didnt_fit'],
					['outcomeReasons', 'too_long'],
					['outcomeReasons', 'wrong_mood'],
					['requestId', 'abcdefgh']
				)
			)
		).toEqual({
			gameId: 7,
			playedOn: '2026-12-18',
			locationId: 3,
			playerIds: [1, 2],
			newPlayers: ['Eva'],
			guests: ['Jonas', null, null],
			expansionIds: [4, 5],
			note: 'Line 1\nLine 2',
			outcome: 'didnt_fit',
			outcomeReasons: ['too_long', 'wrong_mood'],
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
		expect(playFromForm(data())).toMatchObject({ outcome: null, outcomeReasons: [] });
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
		const input: PlayInput = { gameId: game, newPlayers: ['Anna'], guests: ['Jonas', null, 'ANNA', null] };
		const play = createPlay(fx.db, fx.a, input, NOW);
		expect(playValues(play)).toMatchObject({
			playerIds: [play.players[0].id],
			named: [{ name: 'Jonas', on: true, regular: false }],
			guests: 2
		});
		expect(isStoredAs(play, input)).toBe(true);
		for (const guests of [['Jonas', null], ['Jonas', null, null, null], [null, null], ['Jonas', 'Eva', null, null]]) {
			expect(isStoredAs(play, { ...input, guests }), JSON.stringify(guests)).toBe(false);
		}
	});

	it('fills the form from a play', () => {
		const play = createPlay(fx.db, fx.a, { gameId: game, newPlayers: ['Anna'], note: 'Close' }, NOW);
		const values = playValues(play);
		expect(values).toEqual({
			gameId: String(game),
			playedOn: '2026-12-18',
			locationId: KEEP,
			place: '',
			playerIds: [play.players[0].id],
			named: [],
			guests: 0,
			expansionIds: [],
			pending: '',
			note: 'Close',
			outcome: '',
			outcomeReasons: [],
			requestId: ''
		});
		expect(playValues({ ...play, locationId: null, locationName: null }).locationId).toBe('');
	});
});

describe('adoptNames', () => {
	const players = [
		{ id: 1, name: 'Anna' },
		{ id: 2, name: 'Ben' }
	];
	const base = { playerIds: [2], named: [] as { name: string; on: boolean; regular: boolean }[] };

	it('selects known names and adds unknown ones once', () => {
		expect(adoptNames(base, [' anna ', 'Eva', 'eva', ' '], players)).toEqual({
			playerIds: [2, 1],
			named: [{ name: 'Eva', on: true, regular: false }]
		});
	});

	it('switches a deselected new name on again', () => {
		expect(adoptNames({ ...base, named: [{ name: 'Eva', on: false, regular: true }] }, ['eva'], players).named).toEqual([
			{ name: 'Eva', on: true, regular: true }
		]);
	});

	it('takes over new names that exist by now', () => {
		const values = { playerIds: [], named: [{ name: 'Anna', on: true, regular: false }, { name: 'Ben', on: false, regular: false }] };
		expect(adoptNames(values, [], players)).toEqual({ playerIds: [1], named: [] });
	});
});

describe('isUnchanged', () => {
	const base: PlayFormValues = {
		outcome: 'didnt_fit', outcomeReasons: ['too_long', 'wrong_mood'],
		gameId: '1', playedOn: '2026-12-18', locationId: '2', place: '', playerIds: [1, 2], named: [], guests: 1, expansionIds: [3, 4], pending: '', note: '', requestId: ''
	};
	it('overlooks request id, order, deselected names and whitespace', () => {
		const same = { ...base, requestId: 'abcdefgh', outcomeReasons: ['wrong_mood' as const, 'too_long' as const], playerIds: [2, 1], expansionIds: [4, 3], named: [{ name: 'Eva', on: false, regular: false }], pending: ' ' };
		expect(isUnchanged(same, base)).toBe(true);
	});
	it.each([
		[{ gameId: '2' }], [{ playedOn: '2026-12-17' }], [{ locationId: '' }], [{ playerIds: [1] }],
		[{ named: [{ name: 'Eva', on: true, regular: false }] }], [{ guests: 2 }], [{ pending: 'Eva' }], [{ note: 'Close' }], [{ expansionIds: [3] }], [{ locationId: ELSEWHERE, place: 'Alex' }],
		[{ outcome: 'okay' as const }], [{ outcomeReasons: ['too_long' as const] }]
	])('recognises %o', (change) => {
		expect(isUnchanged({ ...base, ...change }, base)).toBe(false);
	});
});
