import { beforeEach, describe, expect, it } from 'vitest';
import type { Game, PlayPatch } from '#lib/games/types.js';
import { archiveGame, createGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation, deleteLocation, renameLocation } from '#lib/server/domain/locations.js';
import {
	countPlays,
	createPlay,
	deletePlay,
	listPlays,
	newestPlays,
	playDays,
	updatePlay,
	type Play,
	type PlayInput
} from '#lib/server/domain/plays.js';
import { createPlayer, deletePlayer, listPlayers } from '#lib/server/domain/players.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

const NOW = new Date('2026-12-18T12:00:00Z');

let fx: ReturnType<typeof testDb>;
let home: number;
let cellar: number;
let azul: Game;
let homeB: number;
let gameB: Game;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Zuhause');
	cellar = createLocation(fx.db, fx.a, 'Keller');
	azul = createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
	homeB = createLocation(fx.db, fx.b, 'Zuhause');
	gameB = createGame(fx.db, fx.b, { title: 'Catan', locationId: homeB });
});

const play = (input: Partial<PlayInput> = {}, account = fx.a, now = NOW) =>
	createPlay(fx.db, account, { gameId: azul.id, ...input }, now);
const names = (p: Play) => p.players.map((player) => player.name);
const playerNames = (account = fx.a) => listPlayers(fx.db, account).map((player) => player.name);
const count = (table: string) =>
	(fx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('createPlay', () => {
	it('nimmt heute und den Standort des Spiels, wenn beides fehlt', () => {
		const created = play();
		expect(created).toEqual({
			id: expect.any(Number),
			game: { id: azul.id, title: 'Azul' },
			playedOn: '2026-12-18',
			locationId: home,
			locationName: 'Zuhause',
			players: [],
			note: null
		});
		expect(listPlays(fx.db, fx.a, {})).toEqual([created]);
	});

	it('rechnet „heute“ nach Berliner Zeit', () => {
		expect(play({}, fx.a, new Date('2026-12-18T23:30:00Z')).playedOn).toBe('2026-12-19');
	});

	it('lässt den Standort leer bei locationId null und nimmt einen genannten Standort', () => {
		const none = play({ locationId: null });
		expect([none.locationId, none.locationName]).toEqual([null, null]);
		const named = play({ locationId: cellar });
		expect([named.locationId, named.locationName]).toEqual([cellar, 'Keller']);
	});

	it('speichert Datum und Notiz', () => {
		const created = play({ playedOn: '2026-12-01', note: 'Knapp gewonnen' });
		expect(created.playedOn).toBe('2026-12-01');
		expect(created.note).toBe('Knapp gewonnen');
	});

	it('nimmt auch heute und, am Berliner Abend, den Berliner Tag an', () => {
		expect(play({ playedOn: '2026-12-18' }).playedOn).toBe('2026-12-18');
		const lateUtc = new Date('2026-12-18T23:30:00Z');
		expect(play({ playedOn: '2026-12-19' }, fx.a, lateUtc).playedOn).toBe('2026-12-19');
	});

	it('lehnt ein Datum nach heute und ein Datum ohne Kalendertag ab', () => {
		expectDomainError(() => play({ playedOn: '2026-12-19' }), 'invalid', 'playedOn');
		expectDomainError(
			() => play({ playedOn: '2026-12-20' }, fx.a, new Date('2026-12-18T23:30:00Z')),
			'invalid',
			'playedOn'
		);
		expectDomainError(() => play({ playedOn: '2026-02-30' }), 'invalid', 'playedOn');
		expect(count('plays')).toBe(0);
	});

	it('prüft Form und Grenzen der Eingabe', () => {
		expectDomainError(() => play({ note: 'x'.repeat(2001) }), 'invalid', 'note');
		expectDomainError(() => play({ requestId: 'kurz' }), 'invalid', 'requestId');
		expectDomainError(() => play({ gameId: 0 }), 'invalid', 'gameId');
		expectDomainError(() => play({ extra: 1 } as unknown as PlayInput), 'invalid', 'extra');
		expectDomainError(() => createPlay(fx.db, fx.a, null as unknown as PlayInput, NOW), 'invalid');
	});

	it('findet nur Spiele, Standorte und Mitspieler des eigenen Kontos', () => {
		const other = createPlayer(fx.db, fx.b, 'Fremd');
		expectDomainError(() => play({ gameId: gameB.id }), 'not_found', 'gameId');
		expectDomainError(() => play({ gameId: 99999 }), 'not_found', 'gameId');
		expectDomainError(() => play({ locationId: homeB }), 'not_found', 'locationId');
		expectDomainError(() => play({ playerIds: [other] }), 'not_found', 'playerIds');
		expectDomainError(() => play({ playerIds: [99999] }), 'not_found', 'playerIds');
		expect(count('plays')).toBe(0);
		expect(play({ gameId: gameB.id }, fx.b).game.title).toBe('Catan');
	});

	describe('requestId', () => {
		it('liefert bei Wiederholung dieselbe Partie und legt nur eine Zeile an', () => {
			const first = play({ requestId: 'anfrage-1' });
			const again = play({ requestId: 'anfrage-1' });
			expect(again).toEqual(first);
			expect(again.id).toBe(first.id);
			expect(count('plays')).toBe(1);
		});

		it('liefert die gespeicherte Partie unverändert, auch wenn die übrigen Angaben abweichen', () => {
			const first = play({ requestId: 'anfrage-1', playedOn: '2026-12-01', note: 'Erste' });
			const other = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
			const again = play({
				requestId: 'anfrage-1',
				gameId: other.id,
				playedOn: '2026-12-02',
				locationId: cellar,
				note: 'Zweite',
				newPlayers: ['Neu']
			});
			expect(again).toEqual(first);
			expect(count('plays')).toBe(1);
			expect(playerNames()).toEqual([]);
		});

		it('lehnt auch bei Wiederholung eine formal falsche Eingabe ab', () => {
			play({ requestId: 'anfrage-1' });
			expectDomainError(() => play({ requestId: 'anfrage-1', playedOn: 'gestern' }), 'invalid', 'playedOn');
		});

		it('liefert den gespeicherten Stand, auch wenn die Partie inzwischen geändert wurde', () => {
			const first = play({ requestId: 'anfrage-1' });
			const edited = updatePlay(fx.db, fx.a, first.id, { note: 'Später' });
			expect(play({ requestId: 'anfrage-1' })).toEqual(edited);
		});

		it('legt ohne requestId bei jedem Aufruf eine neue Partie an', () => {
			const first = play();
			const second = play();
			expect(second.id).not.toBe(first.id);
			expect(count('plays')).toBe(2);
		});

		it('gilt nur im eigenen Konto', () => {
			const mine = play({ requestId: 'anfrage-1' });
			const theirs = play({ gameId: gameB.id, requestId: 'anfrage-1' }, fx.b);
			expect(theirs.id).not.toBe(mine.id);
			expect(theirs.game.title).toBe('Catan');
			expect(listPlays(fx.db, fx.a, {})).toEqual([mine]);
			expect(play({ requestId: 'anfrage-1' })).toEqual(mine);
		});
	});

	it('erlaubt Partien für archivierte Spiele, am Standort, den sie behalten haben', () => {
		const archived = archiveGame(fx.db, fx.a, azul.id);
		expect(archived.locationId).toBe(home);
		const created = play();
		expect(created.game).toEqual({ id: azul.id, title: 'Azul' });
		expect([created.locationId, created.locationName]).toEqual([home, 'Zuhause']);
		expect(play({ locationId: cellar }).locationName).toBe('Keller');
	});

	it('trägt für ein archiviertes Spiel, dessen Standort gelöscht wurde, keinen Standort ein', () => {
		const stored = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
		archiveGame(fx.db, fx.a, stored.id);
		deleteLocation(fx.db, fx.a, cellar);
		expect(getGame(fx.db, fx.a, stored.id).locationId).toBeNull();
		const created = play({ gameId: stored.id });
		expect([created.locationId, created.locationName]).toEqual([null, null]);
	});

	describe('Mitspieler', () => {
		it('nimmt vorhandene Mitspieler, deutsch nach Namen sortiert', () => {
			const zoe = createPlayer(fx.db, fx.a, 'Zoë');
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const aenne = createPlayer(fx.db, fx.a, 'Änne');
			const created = play({ playerIds: [zoe, anna, aenne] });
			expect(created.players).toEqual([
				{ id: anna, name: 'Anna' },
				{ id: aenne, name: 'Änne' },
				{ id: zoe, name: 'Zoë' }
			]);
		});

		it('zählt doppelt gewählte Mitspieler einmal', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna, anna] });
			expect(created.players).toEqual([{ id: anna, name: 'Anna' }]);
			expect(count('play_players')).toBe(1);
		});

		it('ordnet newPlayers über textKey dem vorhandenen Mitspieler zu', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ newPlayers: ['anna'] });
			expect(created.players).toEqual([{ id: anna, name: 'Anna' }]);
			expect(playerNames()).toEqual(['Anna']);
		});

		it('legt neue Mitspieler an, nur einmal je Name, und kürzt sie', () => {
			const created = play({ newPlayers: ['  Zoë ', 'zoë', 'Ben'] });
			expect(names(created)).toEqual(['Ben', 'Zoë']);
			expect(playerNames()).toEqual(['Ben', 'Zoë']);
		});

		it('zählt einen Mitspieler einmal, der als Nummer und als neuer Name vorkommt', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna], newPlayers: ['ANNA', 'Anna'] });
			expect(created.players).toEqual([{ id: anna, name: 'Anna' }]);
			expect(playerNames()).toEqual(['Anna']);
		});

		it('legt neue Mitspieler nur im eigenen Konto an und trennt gleiche Namen', () => {
			const annaB = createPlayer(fx.db, fx.b, 'Anna');
			const created = play({ newPlayers: ['Anna'] });
			expect(created.players[0].id).not.toBe(annaB);
			expect(playerNames(fx.b)).toEqual(['Anna']);
			expect(listPlayers(fx.db, fx.b)[0].id).toBe(annaB);
		});

		it('erlaubt höchstens 50 verschiedene Mitspieler je Partie', () => {
			const ids = Array.from({ length: 30 }, (_, i) => createPlayer(fx.db, fx.a, `P${i}`));
			const fifty = play({
				playerIds: ids,
				newPlayers: Array.from({ length: 20 }, (_, i) => `N${i}`)
			});
			expect(fifty.players).toHaveLength(50);
			expectDomainError(
				() => play({ playerIds: ids, newPlayers: Array.from({ length: 21 }, (_, i) => `M${i}`) }),
				'invalid',
				'newPlayers'
			);
			expect(playerNames().some((name) => name.startsWith('M'))).toBe(false);
			// Doppelte Namen und Nummern zählen einmal.
			expect(play({ playerIds: ids, newPlayers: ['p1', 'P2', 'X'] }).players).toHaveLength(31);
		});

		it('hinterlässt keinen neuen Mitspieler, wenn die Eingabe scheitert', () => {
			expectDomainError(() => play({ newPlayers: ['Neu'], locationId: homeB }), 'not_found', 'locationId');
			expectDomainError(() => play({ newPlayers: ['Neu'], gameId: gameB.id }), 'not_found', 'gameId');
			expectDomainError(() => play({ newPlayers: ['Neu'], playedOn: '2099-01-01' }), 'invalid', 'playedOn');
			expectDomainError(() => play({ newPlayers: ['Neu'], playerIds: [99999] }), 'not_found', 'playerIds');
			expectDomainError(() => play({ newPlayers: ['Neu', ''] }), 'invalid', 'newPlayers');
			expect(playerNames()).toEqual([]);
		});

		it('hinterlässt auch bei einem Fehler nach dem Anlegen weder Mitspieler noch Partie', () => {
			fx.db.exec(
				`CREATE TRIGGER fail_play_players BEFORE INSERT ON play_players
				 BEGIN SELECT RAISE(ABORT, 'Störung'); END`
			);
			expect(() => play({ newPlayers: ['Neu'], note: 'x' })).toThrow('Störung');
			expect(playerNames()).toEqual([]);
			expect(count('plays')).toBe(0);
		});
	});

	describe('Standortname', () => {
		it('bleibt in alten Partien, wenn der Standort später umbenannt wird', () => {
			const old = play();
			renameLocation(fx.db, fx.a, home, 'Wohnzimmer');
			expect(listPlays(fx.db, fx.a, {})).toEqual([old]);
			expect(listPlays(fx.db, fx.a, {})[0].locationName).toBe('Zuhause');
			expect(play().locationName).toBe('Wohnzimmer');
		});

		it('bleibt in alten Partien, wenn das Spiel umzieht', () => {
			const old = play();
			updateGame(fx.db, fx.a, azul.id, { locationId: cellar });
			expect(listPlays(fx.db, fx.a, {})).toEqual([old]);
			expect(play().locationName).toBe('Keller');
		});

		it('bleibt in alten Partien, wenn der Standort gelöscht wird; die Nummer entfällt', () => {
			const moved = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
			const old = play({ gameId: moved.id });
			expect([old.locationId, old.locationName]).toEqual([cellar, 'Keller']);
			updateGame(fx.db, fx.a, moved.id, { locationId: home });
			deleteLocation(fx.db, fx.a, cellar);
			const [after] = listPlays(fx.db, fx.a, { gameId: moved.id });
			expect(after).toEqual({ ...old, locationId: null });
			expect(after.locationName).toBe('Keller');
		});
	});
});

describe('listPlays', () => {
	it('liefert die neuesten Partien zuerst, am selben Tag die zuletzt eingetragene', () => {
		const old = play({ playedOn: '2026-11-01' });
		const early = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-02T08:00:00Z'));
		const late = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-02T09:00:00Z'));
		const newest = play({ playedOn: '2026-12-05' }, fx.a, new Date('2026-12-05T07:00:00Z'));
		expect(listPlays(fx.db, fx.a, {}).map((p) => p.id)).toEqual([newest.id, late.id, early.id, old.id]);
	});

	it('richtet sich am Zeitpunkt der Eingabe, nicht an der Reihenfolge der Nummern', () => {
		const first = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-10T12:00:00Z'));
		const second = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-02T12:00:00Z'));
		expect(listPlays(fx.db, fx.a, {}).map((p) => p.id)).toEqual([first.id, second.id]);
	});

	it('sortiert bei gleichem Tag und gleichem Zeitpunkt nach Nummer, neueste zuerst', () => {
		const first = play({ playedOn: '2026-12-01' });
		const second = play({ playedOn: '2026-12-01' });
		expect(listPlays(fx.db, fx.a, {}).map((p) => p.id)).toEqual([second.id, first.id]);
	});

	it('filtert nach Spiel', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		const one = play();
		const two = play({ gameId: catan.id });
		expect(listPlays(fx.db, fx.a, { gameId: azul.id })).toEqual([one]);
		expect(listPlays(fx.db, fx.a, { gameId: catan.id })).toEqual([two]);
	});

	it('filtert nach Zeitraum, beide Grenzen eingeschlossen', () => {
		for (const day of ['2026-11-30', '2026-12-01', '2026-12-10', '2026-12-11']) play({ playedOn: day });
		const days = (q: Parameters<typeof listPlays>[2]) =>
			listPlays(fx.db, fx.a, q).map((p) => p.playedOn);
		expect(days({ from: '2026-12-01', to: '2026-12-10' })).toEqual(['2026-12-10', '2026-12-01']);
		expect(days({ from: '2026-12-10' })).toEqual(['2026-12-11', '2026-12-10']);
		expect(days({ to: '2026-12-01' })).toEqual(['2026-12-01', '2026-11-30']);
		expect(days({ from: '2026-12-10', to: '2026-12-01' })).toEqual([]);
	});

	it('begrenzt die Anzahl: 100 sind der Standard, höchstens 500', () => {
		for (let i = 0; i < 101; i++) play();
		expect(listPlays(fx.db, fx.a, {})).toHaveLength(100);
		expect(listPlays(fx.db, fx.a, { limit: 101 })).toHaveLength(101);
		expect(listPlays(fx.db, fx.a, { limit: 2 })).toHaveLength(2);
		expect(listPlays(fx.db, fx.a, { limit: 500 })).toHaveLength(101);
		expectDomainError(() => listPlays(fx.db, fx.a, { limit: 501 }), 'invalid', 'limit');
		expectDomainError(() => listPlays(fx.db, fx.a, { limit: 0 }), 'invalid', 'limit');
		expectDomainError(() => listPlays(fx.db, fx.a, { limit: 1.5 }), 'invalid', 'limit');
	});

	it('führt die Mitspieler je Partie auf', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const ben = createPlayer(fx.db, fx.a, 'Ben');
		play({ playerIds: [ben, anna] });
		play();
		const [empty, full] = listPlays(fx.db, fx.a, {});
		expect(empty.players).toEqual([]);
		expect(names(full)).toEqual(['Anna', 'Ben']);
	});

	it('zeigt nur die Partien des eigenen Kontos', () => {
		const mine = play();
		const theirs = play({ gameId: gameB.id }, fx.b);
		expect(listPlays(fx.db, fx.a, {})).toEqual([mine]);
		expect(listPlays(fx.db, fx.b, {})).toEqual([theirs]);
		expectDomainError(() => listPlays(fx.db, fx.a, { gameId: gameB.id }), 'not_found', 'gameId');
		expectDomainError(() => listPlays(fx.db, fx.a, { gameId: 99999 }), 'not_found', 'gameId');
	});

	it('prüft die Filter', () => {
		expectDomainError(() => listPlays(fx.db, fx.a, { from: '2026-02-30' }), 'invalid', 'from');
		expectDomainError(() => listPlays(fx.db, fx.a, { to: 'heute' }), 'invalid', 'to');
		expectDomainError(
			() => listPlays(fx.db, fx.a, { nope: 1 } as unknown as Parameters<typeof listPlays>[2]),
			'invalid',
			'nope'
		);
	});
});

describe('countPlays', () => {
	it('zählt alle Partien, die zu den Filtern passen, unabhängig vom Limit', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		for (const day of ['2026-11-30', '2026-12-01', '2026-12-10', '2026-12-11']) play({ playedOn: day });
		play({ gameId: catan.id, playedOn: '2026-12-05' });
		expect(countPlays(fx.db, fx.a, {})).toBe(5);
		expect(countPlays(fx.db, fx.a, { gameId: azul.id })).toBe(4);
		expect(countPlays(fx.db, fx.a, { gameId: catan.id })).toBe(1);
		expect(countPlays(fx.db, fx.a, { from: '2026-12-01', to: '2026-12-10' })).toBe(3);
		expect(countPlays(fx.db, fx.a, { from: '2026-12-10', to: '2026-12-01' })).toBe(0);
		expect(countPlays(fx.db, fx.a, { gameId: azul.id, from: '2026-12-10' })).toBe(2);
		// Das Limit kürzt die Liste, nicht die Zählung.
		expect(countPlays(fx.db, fx.a, { limit: 2 })).toBe(5);
		expect(listPlays(fx.db, fx.a, { limit: 2 })).toHaveLength(2);
	});

	it('zählt mehr als der Standard von 100 Partien', () => {
		for (let i = 0; i < 101; i++) play();
		expect(listPlays(fx.db, fx.a, {})).toHaveLength(100);
		expect(countPlays(fx.db, fx.a, {})).toBe(101);
	});

	it('zählt dieselben Partien, die listPlays mit einem großen Limit liefert', () => {
		for (const day of ['2026-11-30', '2026-12-01', '2026-12-10']) play({ playedOn: day });
		for (const query of [{}, { from: '2026-12-01' }, { to: '2026-12-01' }, { gameId: azul.id, from: '2026-12-10' }]) {
			expect(countPlays(fx.db, fx.a, query)).toBe(listPlays(fx.db, fx.a, { ...query, limit: 500 }).length);
		}
	});

	it('prüft die Filter wie listPlays und sieht nur das eigene Konto', () => {
		play();
		play({ gameId: azul.id }, fx.a);
		expect(countPlays(fx.db, fx.b, {})).toBe(0);
		expectDomainError(() => countPlays(fx.db, fx.a, { gameId: gameB.id }), 'not_found', 'gameId');
		expectDomainError(() => countPlays(fx.db, fx.a, { gameId: 9999 }), 'not_found', 'gameId');
		expectDomainError(() => countPlays(fx.db, fx.a, { from: 'gestern' }), 'invalid', 'from');
		expectDomainError(() => countPlays(fx.db, fx.a, { limit: 501 }), 'invalid', 'limit');
		expectDomainError(() => countPlays(fx.db, fx.a, { bogus: 1 } as never), 'invalid', 'bogus');
	});
});

describe('updatePlay', () => {
	it('ändert nur die genannten Angaben', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playedOn: '2026-12-01', note: 'Alt', playerIds: [anna] });
		const updated = updatePlay(fx.db, fx.a, created.id, { note: 'Neu' });
		expect(updated).toEqual({ ...created, note: 'Neu' });
		expect(listPlays(fx.db, fx.a, {})).toEqual([updated]);
		expect(updatePlay(fx.db, fx.a, created.id, {}).note).toBe('Neu');
		expect(updatePlay(fx.db, fx.a, created.id, { note: undefined }).note).toBe('Neu');
		expect(updatePlay(fx.db, fx.a, created.id, { note: null }).note).toBeNull();
	});

	it('ändert Datum und Spiel', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		const created = play({ playedOn: '2026-12-01' });
		const updated = updatePlay(fx.db, fx.a, created.id, { playedOn: '2026-11-30', gameId: catan.id });
		expect(updated.playedOn).toBe('2026-11-30');
		expect(updated.game).toEqual({ id: catan.id, title: 'Catan' });
	});

	it('prüft das Datum wie beim Eintragen', () => {
		const created = play();
		const change = (playedOn: string, now = NOW) =>
			updatePlay(fx.db, fx.a, created.id, { playedOn }, now);
		expectDomainError(() => change('2026-12-19'), 'invalid', 'playedOn');
		expectDomainError(() => change('2026-02-30'), 'invalid', 'playedOn');
		expect(listPlays(fx.db, fx.a, {})[0].playedOn).toBe('2026-12-18');
		expect(change('2026-12-19', new Date('2026-12-18T23:30:00Z')).playedOn).toBe('2026-12-19');
	});

	it('nimmt ohne Angabe die jetzige Uhrzeit als Maßstab für „heute“', () => {
		const created = play({ playedOn: '2026-01-01' });
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { playedOn: '2999-01-01' }),
			'invalid',
			'playedOn'
		);
	});

	describe('Mitspieler', () => {
		it('ersetzt die Liste durch playerIds und newPlayers zusammen', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const ben = createPlayer(fx.db, fx.a, 'Ben');
			const created = play({ playerIds: [anna] });
			const updated = updatePlay(fx.db, fx.a, created.id, { playerIds: [ben], newPlayers: ['Cleo', 'ben'] });
			expect(names(updated)).toEqual(['Ben', 'Cleo']);
			expect(playerNames()).toEqual(['Anna', 'Ben', 'Cleo']);
		});

		it('ersetzt die Liste auch, wenn nur newPlayers genannt wird', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna] });
			expect(names(updatePlay(fx.db, fx.a, created.id, { newPlayers: ['anna', 'Ben'] }))).toEqual([
				'Anna',
				'Ben'
			]);
		});

		it('leert die Liste mit einer leeren Liste und lässt sie ohne Angabe unberührt', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna] });
			expect(names(updatePlay(fx.db, fx.a, created.id, { note: 'x' }))).toEqual(['Anna']);
			expect(updatePlay(fx.db, fx.a, created.id, { playerIds: [] }).players).toEqual([]);
			expect(count('play_players')).toBe(0);
		});

		it('nimmt nur Mitspieler des eigenen Kontos und höchstens 50', () => {
			const other = createPlayer(fx.db, fx.b, 'Fremd');
			const created = play();
			expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { playerIds: [other] }), 'not_found', 'playerIds');
			expectDomainError(
				() =>
					updatePlay(fx.db, fx.a, created.id, {
						newPlayers: Array.from({ length: 51 }, (_, i) => `P${i}`)
					}),
				'invalid',
				'newPlayers'
			);
			expect(playerNames()).toEqual([]);
		});
	});

	describe('Standort', () => {
		it('übernimmt beim Wechsel Nummer und aktuellen Namen des neuen Standorts', () => {
			const created = play();
			const moved = updatePlay(fx.db, fx.a, created.id, { locationId: cellar });
			expect([moved.locationId, moved.locationName]).toEqual([cellar, 'Keller']);
			const cleared = updatePlay(fx.db, fx.a, created.id, { locationId: null });
			expect([cleared.locationId, cleared.locationName]).toEqual([null, null]);
			renameLocation(fx.db, fx.a, home, 'Wohnzimmer');
			const back = updatePlay(fx.db, fx.a, created.id, { locationId: home });
			expect([back.locationId, back.locationName]).toEqual([home, 'Wohnzimmer']);
		});

		it('behält den alten Namen, solange der Standort nicht wechselt', () => {
			const created = play();
			renameLocation(fx.db, fx.a, home, 'Wohnzimmer');
			expect(updatePlay(fx.db, fx.a, created.id, { note: 'x' }).locationName).toBe('Zuhause');
			const same = updatePlay(fx.db, fx.a, created.id, { locationId: home });
			expect([same.locationId, same.locationName]).toEqual([home, 'Zuhause']);
		});

		describe('nach dem Löschen des Standorts', () => {
			let created: Play;
			beforeEach(() => {
				const moved = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
				created = play({ gameId: moved.id });
				updateGame(fx.db, fx.a, moved.id, { locationId: home });
				deleteLocation(fx.db, fx.a, cellar);
			});

			it('ändert eine Änderung ohne locationId weder Nummer noch Namen', () => {
				const updated = updatePlay(fx.db, fx.a, created.id, { note: 'x' });
				expect([updated.locationId, updated.locationName]).toEqual([null, 'Keller']);
				expect(updatePlay(fx.db, fx.a, created.id, {}).locationName).toBe('Keller');
				expect(updatePlay(fx.db, fx.a, created.id, { locationId: undefined }).locationName).toBe('Keller');
			});

			it('leert locationId: null auch den Namen', () => {
				const updated = updatePlay(fx.db, fx.a, created.id, { locationId: null });
				expect([updated.locationId, updated.locationName]).toEqual([null, null]);
				expect(listPlays(fx.db, fx.a, {})[0].locationName).toBeNull();
			});

			it('ersetzt ein neuer Standort den alten Namen', () => {
				const updated = updatePlay(fx.db, fx.a, created.id, { locationId: home });
				expect([updated.locationId, updated.locationName]).toEqual([home, 'Zuhause']);
			});
		});

		it('nimmt nur Standorte des eigenen Kontos', () => {
			const created = play();
			expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { locationId: homeB }), 'not_found', 'locationId');
		});
	});

	it('findet nur eigene Partien und eigene Spiele', () => {
		const mine = play();
		const theirs = play({ gameId: gameB.id }, fx.b);
		expectDomainError(() => updatePlay(fx.db, fx.a, theirs.id, { note: 'x' }), 'not_found');
		expectDomainError(() => updatePlay(fx.db, fx.a, 99999, { note: 'x' }), 'not_found');
		// Auch eine ungültige Änderung verrät nichts über fremde Partien.
		expectDomainError(() => updatePlay(fx.db, fx.a, theirs.id, { note: 5 as unknown as string }), 'not_found');
		expectDomainError(() => updatePlay(fx.db, fx.a, mine.id, { gameId: gameB.id }), 'not_found', 'gameId');
		expect(listPlays(fx.db, fx.b, {})).toEqual([theirs]);
		expect(listPlays(fx.db, fx.a, {})).toEqual([mine]);
	});

	it('lehnt unbekannte Angaben und die requestId ab', () => {
		const created = play({ requestId: 'anfrage-1' });
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { requestId: 'anfrage-2' } as unknown as PlayPatch),
			'invalid',
			'requestId'
		);
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { nope: 1 } as unknown as PlayPatch),
			'invalid',
			'nope'
		);
		expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { note: 'x'.repeat(2001) }), 'invalid', 'note');
		expect(play({ requestId: 'anfrage-1' }).id).toBe(created.id);
	});

	it('ändert bei einem Fehler nichts und legt keinen Mitspieler an', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playerIds: [anna], note: 'Alt' });
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { note: 'Neu', newPlayers: ['Neu'], locationId: homeB }),
			'not_found',
			'locationId'
		);
		fx.db.exec(
			`CREATE TRIGGER fail_play_players BEFORE INSERT ON play_players
			 BEGIN SELECT RAISE(ABORT, 'Störung'); END`
		);
		expect(() => updatePlay(fx.db, fx.a, created.id, { note: 'Neu', newPlayers: ['Neu'] })).toThrow('Störung');
		fx.db.exec('DROP TRIGGER fail_play_players');
		expect(listPlays(fx.db, fx.a, {})).toEqual([created]);
		expect(playerNames()).toEqual(['Anna']);
	});
});

describe('deletePlay', () => {
	it('löscht die Partie samt Zuordnung und lässt die Mitspieler stehen', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playerIds: [anna] });
		const kept = play();
		expect(count('play_players')).toBe(1);
		deletePlay(fx.db, fx.a, created.id);
		expect(listPlays(fx.db, fx.a, {})).toEqual([kept]);
		expect(count('play_players')).toBe(0);
		expect(playerNames()).toEqual(['Anna']);
	});

	it('gibt Mitspieler und Spiel wieder zum Löschen frei, sobald keine Partie mehr daran hängt', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playerIds: [anna] });
		expectDomainError(() => deletePlayer(fx.db, fx.a, anna), 'conflict');
		deletePlay(fx.db, fx.a, created.id);
		deletePlayer(fx.db, fx.a, anna);
		expect(getGame(fx.db, fx.a, azul.id).title).toBe('Azul');
	});

	it('findet nur eigene Partien', () => {
		const theirs = play({ gameId: gameB.id }, fx.b);
		expectDomainError(() => deletePlay(fx.db, fx.a, theirs.id), 'not_found');
		expectDomainError(() => deletePlay(fx.db, fx.a, 99999), 'not_found');
		expect(listPlays(fx.db, fx.b, {})).toEqual([theirs]);
		deletePlay(fx.db, fx.b, theirs.id);
		expectDomainError(() => deletePlay(fx.db, fx.b, theirs.id), 'not_found');
	});
});

describe('newestPlays', () => {
	it('liefert eigene Partien in der Reihenfolge von listPlays, auf Wunsch alle', () => {
		play({ gameId: gameB.id }, fx.b);
		for (let i = 0; i < 510; i++) play({ playedOn: `2026-11-${String((i % 30) + 1).padStart(2, '0')}` });
		const all = newestPlays(fx.db, fx.a);
		expect(all).toHaveLength(510);
		expect(all.slice(0, 500)).toEqual(listPlays(fx.db, fx.a, { limit: 500 }));
		expect(newestPlays(fx.db, fx.a, 3)).toEqual(all.slice(0, 3));
	});
});

describe('playDays', () => {
	const play = (gameId: number, playedOn: string, at: string) =>
		createPlay(fx.db, fx.a, { gameId, playedOn }, new Date(at));

	it('nennt je Tag das Spiel der neuesten Partie und wie viele es waren, ab dem ersten Tag', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		play(azul.id, '2026-11-30', '2026-12-01T10:00:00Z');
		play(catan.id, '2026-12-06', '2026-12-06T18:00:00Z');
		play(azul.id, '2026-12-06', '2026-12-06T20:00:00Z');
		play(catan.id, '2026-12-01', '2026-12-07T10:00:00Z');
		expect(playDays(fx.db, fx.a, '2026-12-01')).toEqual([
			{ day: '2026-12-06', gameId: azul.id, count: 2 },
			{ day: '2026-12-01', gameId: catan.id, count: 1 }
		]);
	});

	it('kennt archivierte Spiele und nie ein fremdes Konto', () => {
		play(azul.id, '2026-12-01', '2026-12-01T10:00:00Z');
		archiveGame(fx.db, fx.a, azul.id);
		createPlay(fx.db, fx.b, { gameId: gameB.id, playedOn: '2026-12-02' }, NOW);
		expect(playDays(fx.db, fx.a, '2026-01-01')).toEqual([{ day: '2026-12-01', gameId: azul.id, count: 1 }]);
	});
});
