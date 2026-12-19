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
		const azul = createGame(db, a, { title: 'Azul', locationId: home, note: 'Geschenk', bggId: 77, estimated: ['tags'], tags: ['Legespiel'] });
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
		expect(data.games).toEqual([getGame(db, a, azul.id), getGame(db, a, old.id)]);
		expect(data.plays).toHaveLength(505);
		expect(data.plays).toEqual(newestPlays(db, a));
	});

	it('enthält nichts Fremdes, keine Schlüssel, Sitzungen und BGG-Werte', () => {
		const { db, a, b } = testDb();
		const home = createLocation(db, b, 'Geheimort');
		const game = createGame(db, b, { title: 'Geheimspiel', locationId: home });
		createPlay(db, b, { gameId: game.id, newPlayers: ['Geheimperson'], note: 'Geheimnotiz' }, NOW);
		const mine = createGame(db, a, { title: 'Azul', locationId: createLocation(db, a, 'Zuhause'), bggId: 77 });
		db.prepare(
			`INSERT INTO bgg_data (bgg_id, name, min_players, average_weight, votes, fetched_at)
			 VALUES (77, 'BGG-Name', 2, 1.77, '{"2":{"best":4242,"recommended":0,"notRecommended":0}}', '2026-12-01')`
		).run();
		const key = createKey(db, a, 'Schlüsselname', false);
		const session = createSession(db, a, NOW);
		const hashes = [
			...(db.prepare('SELECT key_hash AS h FROM api_keys').all() as { h: string }[]),
			...(db.prepare('SELECT token_hash AS h FROM sessions').all() as { h: string }[])
		].map(({ h }) => h);

		const data = exportAccount(db, a, NOW);
		const text = JSON.stringify(data);
		for (const secret of ['Geheim', 'BGG-Name', '1.77', '4242', 'Schlüsselname', key.secret, session, ...hashes, 'konto-a', 'id.test']) {
			expect(text, secret).not.toContain(secret);
		}
		expect(data.games).toMatchObject([{ id: mine.id, bggId: 77, minPlayers: null }]);
		expect(data.plays).toEqual([]);
	});
});
