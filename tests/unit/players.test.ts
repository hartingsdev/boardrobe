import { beforeEach, describe, expect, it } from 'vitest';
import { createLocation, listLocations } from '#lib/server/domain/locations.js';
import {
	createPlayer,
	deletePlayer,
	listPlayers,
	playersByLastPlay,
	renamePlayer,
	requirePlayer
} from '#lib/server/domain/players.js';
import { createGame } from '#lib/server/domain/games.js';
import { createPlay } from '#lib/server/domain/plays.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
beforeEach(() => {
	fx = testDb();
});

const names = (rows: { name: string }[]) => rows.map((row) => row.name);

/** Trägt eine Partie mit dem Mitspieler ein. */
function addPlay(accountId: number, playerId: number): void {
	const { db } = fx;
	const location = listLocations(db, accountId)[0]?.id ?? createLocation(db, accountId, 'Zuhause');
	const game = createGame(db, accountId, { title: 'Azul', locationId: location });
	createPlay(db, accountId, { gameId: game.id, playerIds: [playerId] }, new Date());
}

describe('createPlayer und listPlayers', () => {
	it('legt Mitspieler an und listet sie nach Namen, deutsch sortiert', () => {
		const { db, a } = fx;
		const zoe = createPlayer(db, a, 'Zoë');
		const anna = createPlayer(db, a, 'anna');
		const aenne = createPlayer(db, a, 'Änne');
		expect(listPlayers(db, a)).toEqual([
			{ id: anna, name: 'anna' },
			{ id: aenne, name: 'Änne' },
			{ id: zoe, name: 'Zoë' }
		]);
	});

	it('kürzt den Namen', () => {
		const { db, a } = fx;
		createPlayer(db, a, '  Anna ');
		expect(names(listPlayers(db, a))).toEqual(['Anna']);
	});

	it('weist leere, zu lange und falsche Namen mit Feld name ab', () => {
		const { db, a } = fx;
		expectDomainError(() => createPlayer(db, a, ''), 'invalid', 'name');
		expectDomainError(() => createPlayer(db, a, '  '), 'invalid', 'name');
		expectDomainError(() => createPlayer(db, a, 'x'.repeat(201)), 'invalid', 'name');
		expectDomainError(() => createPlayer(db, a, null as unknown as string), 'invalid', 'name');
		expect(listPlayers(db, a)).toEqual([]);
	});

	it('erkennt „Anna“ und „ ANNA“ als denselben Namen, aber nur im selben Konto', () => {
		const { db, a, b } = fx;
		createPlayer(db, a, 'Anna');
		const error = expectDomainError(() => createPlayer(db, a, ' ANNA'), 'conflict', 'name');
		expect(error.message).toBe('Es gibt schon einen Mitspieler „ANNA“.');
		createPlayer(db, b, 'Anna');
		expect(names(listPlayers(db, b))).toEqual(['Anna']);
	});

	it('zeigt dem anderen Konto nichts', () => {
		const { db, a, b } = fx;
		createPlayer(db, a, 'Anna');
		expect(listPlayers(db, b)).toEqual([]);
	});
});

describe('renamePlayer', () => {
	it('benennt um, auch wenn der Mitspieler Partien hat', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		addPlay(a, id);
		renamePlayer(db, a, id, ' Anne ');
		expect(names(listPlayers(db, a))).toEqual(['Anne']);
	});

	it('erlaubt, nur die Schreibweise zu ändern, und weist fremde Namen im Konto ab', () => {
		const { db, a } = fx;
		const anna = createPlayer(db, a, 'anna');
		createPlayer(db, a, 'Ben');
		renamePlayer(db, a, anna, 'Anna');
		expectDomainError(() => renamePlayer(db, a, anna, 'BEN'), 'conflict', 'name');
		expect(names(listPlayers(db, a))).toEqual(['Anna', 'Ben']);
	});

	it('weist ungültige Namen ab', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		expectDomainError(() => renamePlayer(db, a, id, ''), 'invalid', 'name');
	});

	it('kennt unbekannte Mitspieler nicht', () => {
		expectDomainError(() => renamePlayer(fx.db, fx.a, 9999, 'Anna'), 'not_found');
	});
});

describe('deletePlayer', () => {
	it('löscht einen Mitspieler ohne Partien', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		createPlayer(db, a, 'Ben');
		deletePlayer(db, a, id);
		expect(names(listPlayers(db, a))).toEqual(['Ben']);
	});

	it('ergibt conflict bei einem Mitspieler mit Partien und lässt ihn stehen', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		addPlay(a, id);
		const error = expectDomainError(() => deletePlayer(db, a, id), 'conflict');
		expect(error.message).toBe('Dieser Mitspieler hat Partien. Du kannst ihn umbenennen, aber nicht löschen.');
		expect(names(listPlayers(db, a))).toEqual(['Anna']);
	});

	it('kennt unbekannte Mitspieler nicht', () => {
		expectDomainError(() => deletePlayer(fx.db, fx.a, 9999), 'not_found');
	});
});

describe('requirePlayer', () => {
	it('lässt eigene Mitspieler durch und ergibt sonst not_found', () => {
		const { db, a, b } = fx;
		const mine = createPlayer(db, a, 'Anna');
		expect(() => requirePlayer(db, a, mine)).not.toThrow();
		expectDomainError(() => requirePlayer(db, b, mine), 'not_found');
		expectDomainError(() => requirePlayer(db, a, 9999), 'not_found');
		expectDomainError(() => requirePlayer(db, b, mine, 'playerIds'), 'not_found', 'playerIds');
	});
});

describe('fremde Mitspieler', () => {
	type Call = (db: typeof fx.db, account: number, id: number) => void;
	const calls: [string, Call][] = [
		['renamePlayer', (db, account, id) => renamePlayer(db, account, id, 'Neu')],
		['deletePlayer', (db, account, id) => deletePlayer(db, account, id)]
	];

	it.each(calls)('ergeben bei %s not_found und ändern nichts', (_name, call) => {
		const { db, a, b } = fx;
		const mine = createPlayer(db, a, 'Anna');
		createPlayer(db, b, 'Anna');
		const before = JSON.stringify([listPlayers(db, a), listPlayers(db, b)]);
		expectDomainError(() => call(db, b, mine), 'not_found');
		expect(JSON.stringify([listPlayers(db, a), listPlayers(db, b)])).toBe(before);
	});
});

describe('playersByLastPlay', () => {
	it('stellt zuletzt dabei Gewesene nach vorn, danach alle anderen nach Namen', () => {
		const { db, a, b } = fx;
		const ids = Object.fromEntries(['Anna', 'Ben', 'Cem', 'Dana', 'Änne'].map((name) => [name, createPlayer(db, a, name)]));
		const game = createGame(db, a, { title: 'Azul', locationId: createLocation(db, a, 'Zuhause') }).id;
		const on = (playedOn: string, ...playerIds: number[]) => createPlay(db, a, { gameId: game, playedOn, playerIds }, new Date());
		on('2026-11-01', ids.Ben, ids.Dana);
		on('2026-10-01', ids.Cem, ids.Ben);
		addPlay(b, createPlayer(db, b, 'Fremd'));
		expect(playersByLastPlay(db, a)).toEqual(
			['Ben', 'Dana', 'Cem', 'Anna', 'Änne'].map((name) => ({ id: ids[name], name }))
		);
	});
});
