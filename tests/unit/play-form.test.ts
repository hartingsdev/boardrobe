import { beforeEach, describe, expect, it } from 'vitest';
import { adoptNames, isStoredAs, isUnchanged, KEEP, playFromForm, playValues } from '#lib/games/play-form.js';
import type { PlayInput } from '#lib/games/types.js';
import { createGame } from '#lib/server/domain/games.js';
import { createLocation, deleteLocation, renameLocation } from '#lib/server/domain/locations.js';
import { createPlay, updatePlay } from '#lib/server/domain/plays.js';
import { expectDomainError } from '../support/domain';
import { testDb } from '../support/db';

const NOW = new Date('2026-12-18T12:00:00Z');

function data(...values: [string, string][]) {
	const form = new FormData();
	for (const [name, value] of values) form.append(name, value);
	return form;
}

describe('playFromForm', () => {
	it('liest alle Felder', () => {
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
					['note', ' Zeile 1\r\nZeile 2 '],
					['requestId', 'abcdefgh']
				)
			)
		).toEqual({
			gameId: 7,
			playedOn: '2026-12-18',
			locationId: 3,
			playerIds: [1, 2],
			newPlayers: ['Eva'],
			note: 'Zeile 1\nZeile 2',
			requestId: 'abcdefgh'
		});
	});

	it('nennt einen unveränderten Standort nicht und leert auf Wunsch', () => {
		expect(playFromForm(data(['locationId', KEEP]))).not.toHaveProperty('locationId');
		expect(playFromForm(data(['locationId', '']))).toMatchObject({ locationId: null, note: null });
		expect(playFromForm(data(['requestId', '']))).not.toHaveProperty('requestId');
	});
});

describe('mit der Fachlogik', () => {
	let fx: ReturnType<typeof testDb>;
	let home: number;
	let game: number;
	beforeEach(() => {
		fx = testDb();
		home = createLocation(fx.db, fx.a, 'Zuhause');
		game = createGame(fx.db, fx.a, { title: 'Azul', locationId: home }).id;
	});

	it('meldet ein fehlendes Spiel am Feld', () => {
		expectDomainError(
			() => createPlay(fx.db, fx.a, playFromForm(data(['gameId', ''], ['playedOn', '2026-12-18'])), NOW),
			'invalid',
			'gameId'
		);
	});

	it('behält den Namen eines gelöschten Standorts', () => {
		const away = createLocation(fx.db, fx.a, 'Ferienhaus');
		const play = createPlay(fx.db, fx.a, { gameId: game, locationId: away }, NOW);
		deleteLocation(fx.db, fx.a, away);
		const { requestId: _, ...patch } = playFromForm(data(['gameId', String(game)], ['playedOn', '2026-12-17'], ['locationId', KEEP]));
		expect(updatePlay(fx.db, fx.a, play.id, patch, NOW)).toMatchObject({ playedOn: '2026-12-17', locationName: 'Ferienhaus' });
	});

	it('erkennt, ob die gespeicherte Partie der Eingabe entspricht', () => {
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
		renameLocation(fx.db, fx.a, home, 'Daheim');
		expect(isStoredAs(play, input)).toBe(true);
		const changes: Partial<PlayInput>[] = [
			{ gameId: game + 1 },
			{ playedOn: '2026-12-17' },
			{ locationId: null },
			{ note: 'Revanche' },
			{ newPlayers: ['Anna'] },
			{ newPlayers: ['Anna', 'Ben', 'Cem'] },
			{ playerIds: [anna.id, ben.id, 999], newPlayers: [] }
		];
		for (const change of changes) {
			expect(isStoredAs(play, { ...input, ...change }), JSON.stringify(change)).toBe(false);
		}
	});

	it('füllt das Formular aus einer Partie', () => {
		const play = createPlay(fx.db, fx.a, { gameId: game, newPlayers: ['Anna'], note: 'Knapp' }, NOW);
		const values = playValues(play);
		expect(values).toEqual({
			gameId: String(game),
			playedOn: '2026-12-18',
			locationId: KEEP,
			playerIds: [play.players[0].id],
			newPlayers: [],
			pending: '',
			note: 'Knapp',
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
	const base = { playerIds: [2], newPlayers: [] as { name: string; on: boolean }[] };

	it('wählt bekannte Namen aus und legt unbekannte einmal an', () => {
		expect(adoptNames(base, [' anna ', 'Eva', 'eva', ' '], players)).toEqual({
			playerIds: [2, 1],
			newPlayers: [{ name: 'Eva', on: true }]
		});
	});

	it('schaltet einen abgewählten neuen Namen wieder ein', () => {
		expect(adoptNames({ ...base, newPlayers: [{ name: 'Eva', on: false }] }, ['eva'], players).newPlayers).toEqual([
			{ name: 'Eva', on: true }
		]);
	});

	it('übernimmt neue Namen, die es inzwischen gibt', () => {
		const values = { playerIds: [], newPlayers: [{ name: 'Anna', on: true }, { name: 'Ben', on: false }] };
		expect(adoptNames(values, [], players)).toEqual({ playerIds: [1], newPlayers: [] });
	});
});

describe('isUnchanged', () => {
	const base = {
		gameId: '1', playedOn: '2026-12-18', locationId: '2', playerIds: [1, 2], newPlayers: [], pending: '', note: '', requestId: ''
	};
	it('übersieht Kennung, Reihenfolge, Abgewähltes und Leerraum', () => {
		const same = { ...base, requestId: 'abcdefgh', playerIds: [2, 1], newPlayers: [{ name: 'Eva', on: false }], pending: ' ' };
		expect(isUnchanged(same, base)).toBe(true);
	});
	it.each([
		[{ gameId: '2' }], [{ playedOn: '2026-12-17' }], [{ locationId: '' }], [{ playerIds: [1] }],
		[{ newPlayers: [{ name: 'Eva', on: true }] }], [{ pending: 'Eva' }], [{ note: 'Knapp' }]
	])('erkennt %o', (change) => {
		expect(isUnchanged({ ...base, ...change }, base)).toBe(false);
	});
});
