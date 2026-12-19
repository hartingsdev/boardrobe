import { describe, expect, it } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { createSession } from '#lib/server/auth/session.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { archiveGame, createGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlayer } from '#lib/server/domain/players.js';
import { createPlay, newestPlays } from '#lib/server/domain/plays.js';
import { testDb } from '../support/db';

const NOW = new Date('2026-12-18T12:00:00Z');

describe('exportAccount', () => {
	it('enthält alle eigenen Daten, auch archivierte Spiele und mehr als 500 Partien', () => {
		const { db, a } = testDb();
		const home = createLocation(db, a, 'Zuhause');
		const away = createLocation(db, a, 'Ferienhaus');
		const azul = createGame(db, a, {
			title: 'Azul',
			locationId: home,
			note: 'Geschenk',
			motif: 'kessel',
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['tags', 'bestPlayers', 'poorPlayers'],
			tags: ['Legespiel']
		});
		const old = createGame(db, a, { title: 'Monopoly', locationId: away });
		archiveGame(db, a, old.id);
		const anna = createPlayer(db, a, 'Anna');
		for (let i = 0; i < 505; i++) createPlay(db, a, { gameId: azul.id, playerIds: [anna], note: `Nr. ${i}` }, NOW);

		const data = exportAccount(db, a, NOW);
		expect(Object.keys(data)).toEqual(['version', 'exportedAt', 'locations', 'players', 'games', 'plays']);
		expect(data).toMatchObject({ version: 1, exportedAt: '2026-12-18T12:00:00.000Z' });
		expect(data.locations).toEqual([
			{ id: home, name: 'Zuhause', isMain: true },
			{ id: away, name: 'Ferienhaus', isMain: false }
		]);
		expect(data.players).toEqual([{ id: anna, name: 'Anna' }]);
		const exported = (id: number) => {
			const { imageId, ...rest } = getGame(db, a, id);
			return { ...rest, hasImage: imageId !== null };
		};
		expect(data.games).toEqual([exported(azul.id), exported(old.id)]);
		expect(data.games[0]).toMatchObject({
			motif: 'kessel',
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers', 'tags']
		});
		expect(data.games[1]).toMatchObject({ motif: null, bestPlayers: [], poorPlayers: [] });
		expect(data.plays).toHaveLength(505);
		expect(data.plays).toEqual(newestPlays(db, a));
	});

	it('nennt bei einem Spiel nur, ob es ein eigenes Bild hat, nicht dessen Kennung', () => {
		const { db, a } = testDb();
		const home = createLocation(db, a, 'Zuhause');
		const with_ = createGame(db, a, { title: 'Azul', locationId: home });
		const without = createGame(db, a, { title: 'Brass', locationId: home });
		const id = 'abcdef0123456789abcdef0123456789';
		db.prepare('UPDATE games SET image_id = ? WHERE id = ?').run(id, with_.id);

		const data = exportAccount(db, a, NOW);
		const [first, second] = data.games;
		expect(first).toMatchObject({ id: with_.id, hasImage: true });
		expect(second).toMatchObject({ id: without.id, hasImage: false });
		expect(Object.keys(first)).not.toContain('imageId');
		expect(JSON.stringify(data)).not.toContain(id);
	});

	it('enthält nichts Fremdes, keine Schlüssel und Sitzungen', () => {
		const { db, a, b } = testDb();
		const home = createLocation(db, b, 'Geheimort');
		const game = createGame(db, b, { title: 'Geheimspiel', locationId: home, bestPlayers: [7] });
		createPlay(db, b, { gameId: game.id, newPlayers: ['Geheimperson'], note: 'Geheimnotiz' }, NOW);
		const mine = createGame(db, a, { title: 'Azul', locationId: createLocation(db, a, 'Zuhause') });
		const key = createKey(db, a, 'Schlüsselname', false);
		const session = createSession(db, a, NOW);
		const hashes = [
			...(db.prepare('SELECT key_hash AS h FROM api_keys').all() as { h: string }[]),
			...(db.prepare('SELECT token_hash AS h FROM sessions').all() as { h: string }[])
		].map(({ h }) => h);

		const data = exportAccount(db, a, NOW);
		const text = JSON.stringify(data);
		for (const secret of ['Geheim', '"bestPlayers":[7]', 'Schlüsselname', key.secret, session, ...hashes, 'konto-a', 'id.test']) {
			expect(text, secret).not.toContain(secret);
		}
		expect(data.games).toMatchObject([{ id: mine.id, minPlayers: null, bestPlayers: [], poorPlayers: [] }]);
		expect(data.plays).toEqual([]);
	});
});
