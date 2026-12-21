import { describe, expect, it } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { createSession } from '#lib/server/auth/session.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { CATEGORIES, createLabel } from '#lib/server/domain/labels.js';
import { archiveGame, createGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlayer } from '#lib/server/domain/players.js';
import { createPlay, newestPlays } from '#lib/server/domain/plays.js';
import { importGames } from '#lib/server/domain/import.js';
import { testDb } from '../support/db';

const NOW = new Date('2026-12-18T12:00:00Z');

describe('exportAccount', () => {
	it('keeps player counts up to 999 through export and import', () => {
		const { db, a, b } = testDb();
		const counts = { minPlayers: 100, maxPlayers: 999, bestPlayers: [100], poorPlayers: [999] };
		createGame(db, a, {
			title: 'Crowd',
			locationId: createLocation(db, a, 'Home'),
			...counts,
			expansions: [{ name: 'More', minPlayers: 100, maxPlayers: 999 }]
		});
		const [game] = exportAccount(db, a, NOW).games;
		expect(game).toMatchObject({ ...counts, expansions: [{ minPlayers: 100, maxPlayers: 999 }] });

		createLocation(db, b, 'Home');
		const expansions = game.expansions.map(({ id: _, ...expansion }) => expansion);
		importGames(db, b, [{ title: game.title, location: 'Home', ...counts, expansions }], false);
		expect(exportAccount(db, b, NOW).games).toMatchObject([{ ...counts, expansions }]);
	});

	it('contains all of the account’s own data, including archived games and more than 500 plays', () => {
		const { db, a } = testDb();
		const home = createLocation(db, a, 'Home');
		const away = createLocation(db, a, 'Holiday home');
		const anna = createPlayer(db, a, 'Anna');
		const unused = createLabel(CATEGORIES, db, a, 'Unused');
		const azul = createGame(db, a, {
			title: 'Azul',
			locationId: home,
			note: 'Gift',
			motif: 'cauldron',
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['categories', 'bestPlayers', 'poorPlayers'],
			categories: ['Tile-laying'],
			tags: ['Portugal'],
			rulesUrl: 'https://example.org/rules',
			explainerIds: [anna],
			expansions: [{ name: 'Crystal Mosaic', year: 2020 }]
		});
		const old = createGame(db, a, { title: 'Monopoly', locationId: away });
		archiveGame(db, a, old.id);
		for (let i = 0; i < 505; i++) createPlay(db, a, { gameId: azul.id, playerIds: [anna], note: `No. ${i}` }, NOW);
		createPlay(db, a, { gameId: azul.id, outcome: 'didnt_fit', outcomeReasons: ['too_long'], newPlayers: ['Anna'], guests: ['Jonas'], winners: ['Jonas'] }, NOW);

		const data = exportAccount(db, a, NOW);
		expect(Object.keys(data)).toEqual(['version', 'exportedAt', 'locations', 'players', 'categories', 'tags', 'games', 'plays']);
		expect(data).toMatchObject({ version: 3, exportedAt: '2026-12-18T12:00:00.000Z' });
		expect(data.locations).toEqual([
			{ id: home, name: 'Home', isMain: true },
			{ id: away, name: 'Holiday home', isMain: false }
		]);
		expect(data.players).toEqual([{ id: anna, name: 'Anna', regular: true }]);
		expect(data.categories).toEqual([
			{ id: expect.any(Number), name: 'Tile-laying' },
			{ id: unused, name: 'Unused' }
		]);
		expect(data.tags).toEqual([{ id: expect.any(Number), name: 'Portugal' }]);
		const exported = (id: number) => {
			const { imageId, ...rest } = getGame(db, a, id);
			return { ...rest, hasImage: imageId !== null };
		};
		expect(data.games).toEqual([exported(azul.id), exported(old.id)]);
		expect(data.games[0]).toMatchObject({
			motif: 'cauldron',
			bestPlayers: [3, 4],
			poorPlayers: [2],
			rulesUrl: 'https://example.org/rules',
			explainerIds: [anna],
			expansions: [{ name: 'Crystal Mosaic', year: 2020 }],
			estimated: ['bestPlayers', 'poorPlayers', 'categories']
		});
		expect(data.games[1]).toMatchObject({ motif: null, bestPlayers: [], poorPlayers: [] });
		expect(data.plays).toHaveLength(506);
		expect(data.plays[0]).toMatchObject({ outcome: 'didnt_fit', outcomeReasons: ['too_long'], winners: ['Jonas'], won: null });
		expect(data.plays[1]).toMatchObject({ winners: [], won: null, outcome: null, outcomeReasons: [] });
		expect(data.plays).toEqual(newestPlays(db, a));
	});

	it('says of a game only whether it has a picture of its own, not the picture’s identifier', () => {
		const { db, a } = testDb();
		const home = createLocation(db, a, 'Home');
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

	it('contains nothing of others, no keys and no sessions', () => {
		const { db, a, b } = testDb();
		const home = createLocation(db, b, 'SecretPlace');
		const game = createGame(db, b, { title: 'SecretGame', locationId: home, bestPlayers: [7] });
		createPlay(db, b, { gameId: game.id, newPlayers: ['SecretPerson'], guests: ['SecretGuest'], note: 'SecretNote', outcome: 'didnt_fit' }, NOW);
		const mine = createGame(db, a, { title: 'Azul', locationId: createLocation(db, a, 'Home') });
		const key = createKey(db, a, 'KeyName', false);
		const session = createSession(db, a, NOW);
		const hashes = [
			...(db.prepare('SELECT key_hash AS h FROM api_keys').all() as { h: string }[]),
			...(db.prepare('SELECT token_hash AS h FROM sessions').all() as { h: string }[])
		].map(({ h }) => h);

		const data = exportAccount(db, a, NOW);
		const text = JSON.stringify(data);
		for (const secret of ['Secret', '"bestPlayers":[7]', 'didnt_fit', 'KeyName', key.secret, session, ...hashes, 'account-a', 'id.test']) {
			expect(text, secret).not.toContain(secret);
		}
		expect(data.games).toMatchObject([{ id: mine.id, minPlayers: null, bestPlayers: [], poorPlayers: [] }]);
		expect(data.plays).toEqual([]);
	});
});
