import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { posterSvg } from '#lib/games/poster.js';
import { archiveGame, createGame, deleteGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlayer } from '#lib/server/domain/players.js';
import { createPlay } from '#lib/server/domain/plays.js';
import { sharedGames } from '#lib/server/domain/shared-games.js';
import { readImage, readSharedImage, removeImage, saveImage } from '#lib/server/images.js';
import { readerOf } from '#lib/server/scope.js';
import { MOTIFS } from '#lib/shared/types.js';
import { testDb } from '../support/db';
import { expectDomainRejection } from '../support/domain';
import { picture } from '../support/pictures';

let fx: ReturnType<typeof testDb>;
let config: { dataDir: string };
let home: number;

beforeEach(() => {
	fx = testDb();
	config = { dataDir: mkdtempSync(join(tmpdir(), 'boardrobe-shared-')) };
	home = createLocation(fx.db, fx.a, 'SecretPlace');
});
afterEach(() => rmSync(config.dataDir, { recursive: true, force: true }));

const viewer = () => readerOf(fx.a.accountId);
const NOW = new Date('2026-12-20T12:00:00Z');

describe('the games a visitor gets', () => {
	it('have exactly these fields, and nothing private in them', () => {
		const { db, a } = fx;
		const anna = createPlayer(db, a, 'SecretPerson');
		const { id } = createGame(db, a, {
			title: 'Azul',
			locationId: home,
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			bestPlayers: [2],
			poorPlayers: [4],
			note: 'SecretNote',
			categories: ['SecretCategory'],
			tags: ['Dice SecretTag'],
			edition: 'SecretEdition',
			description: 'SecretDescription',
			year: 2017,
			weight: 1.8,
			bggRating: 7.7,
			bggUrl: 'https://example.org/SecretLink',
			rulesUrl: 'https://example.org/SecretRules',
			explainerIds: [anna],
			expansions: [{ name: 'SecretExpansion' }],
			estimated: ['minPlayers'],
			playedBefore: true
		});
		createPlay(db, a, { gameId: id, note: 'SecretPlay', guests: ['SecretGuest'] }, NOW);
		const games = sharedGames(db, viewer());
		expect(games).toEqual([
			{
				id: 1,
				title: 'Azul',
				minPlayers: 2,
				maxPlayers: 4,
				minMinutes: 30,
				maxMinutes: 45,
				bestPlayers: [2],
				poorPlayers: [4],
				motif: 'dice',
				color: expect.any(Number),
				imageId: null
			}
		]);
		expect(JSON.stringify(games)).not.toMatch(/secret/i);
	});

	it('leave out archived games and those of other accounts', () => {
		const { db, a, b } = fx;
		createGame(db, a, { title: 'Here', locationId: home });
		const old = createGame(db, a, { title: 'Archived', locationId: home });
		archiveGame(db, a, old.id);
		createGame(db, b, { title: 'Foreign', locationId: createLocation(db, b, 'Elsewhere') });
		expect(sharedGames(db, viewer()).map(({ title }) => title)).toEqual(['Here']);
	});

	it('are sorted by title and numbered through, so that neither the numbers of the account nor the order of adding leave it', () => {
		const { db, a, b } = fx;
		const there = createLocation(db, b, 'Elsewhere');
		for (let index = 0; index < 5; index += 1) createGame(db, b, { title: `Foreign ${index}`, locationId: there });
		const ids = ['Zoo', 'Azul', 'moor', 'Ägypten'].map((title) => createGame(db, a, { title, locationId: home }).id);
		deleteGame(db, config, a, ids[1]);
		expect(sharedGames(db, viewer()).map(({ id, title }) => [id, title])).toEqual([[1, 'Ägypten'], [2, 'moor'], [3, 'Zoo']]);
	});

	it('look exactly as for the owner', () => {
		const { db, a } = fx;
		const plain = [['Card game'], ['Dice'], ['Family'], []].flatMap((labels, index) => [
			{ title: `Category ${index}`, categories: labels },
			{ title: `Tag ${index}`, tags: labels },
			{ title: `Colour ${index}`, categories: labels, color: index + 1 }
		]);
		for (const game of [...plain, ...MOTIFS.map((motif) => ({ title: motif, motif })), { title: 'Both', motif: 'mars' as const, color: 5 }]) {
			const own = createGame(db, a, { ...game, locationId: home });
			const shared = sharedGames(db, viewer()).find(({ title }) => title === game.title)!;
			expect(posterSvg({ ...shared, categories: [], tags: [] }), game.title).toBe(posterSvg(getGame(db, a, own.id)));
		}
	});
});

describe('the pictures a visitor gets', () => {
	const add = async (title: string, owner = fx.a, locationId = home) => {
		const { id } = createGame(fx.db, owner, { title, locationId });
		return { id, imageId: await saveImage(fx.db, config, owner, id, await picture('jpeg', 400, 300)) };
	};

	it('are the small ones of the games on the shelf', async () => {
		const { id, imageId } = await add('Azul');
		expect(sharedGames(fx.db, viewer())[0].imageId).toBe(imageId);
		expect(await readSharedImage(fx.db, config, viewer(), imageId)).toEqual(await readImage(fx.db, config, fx.a, id, 'small'));
	});

	it('are never those of archived games, of others, replaced or removed ones, or other files', async () => {
		const { db, a, b } = fx;
		const refused = (imageId: string) => expectDomainRejection(readSharedImage(db, config, viewer(), imageId), 'not_found');
		const archived = await add('Archived');
		archiveGame(db, a, archived.id);
		await refused(archived.imageId);
		const foreign = await add('Foreign', b, createLocation(db, b, 'Elsewhere'));
		await refused(foreign.imageId);
		const replaced = await add('Replaced');
		await saveImage(db, config, a, replaced.id, await picture('png', 60, 40));
		await refused(replaced.imageId);
		const removed = await add('Removed');
		await removeImage(db, config, a, removed.id);
		await refused(removed.imageId);
		for (const wrong of ['', '0'.repeat(32), '../../app.db', `${replaced.imageId}-large`, '%']) await refused(wrong);
	});

	it('with a missing file are missing, too', async () => {
		const { imageId } = await add('Azul');
		const folder = join(config.dataDir, 'images', String(fx.a.accountId));
		expect(readFileSync(join(folder, `${imageId}-small.webp`)).length).toBeGreaterThan(0);
		rmSync(join(folder, `${imageId}-small.webp`));
		await expectDomainRejection(readSharedImage(fx.db, config, viewer(), imageId), 'not_found');
	});
});
