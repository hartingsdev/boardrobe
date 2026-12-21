import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formValues, type GameFormValues } from '#lib/games/form.js';
import type { GameInput } from '#lib/games/types.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { archiveGame, changeLocations, confirmEstimates, createGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { allPlayers, listPlayers, renamePlayer } from '#lib/server/domain/players.js';
import { getRuntime } from '#lib/server/runtime.js';
import { actions } from '../../src/routes/(app)/games/[id]/edit/+page.server';

let fx: ReturnType<typeof testDb>;
let home: number;
let cellar: number;
let attic: number;
let id: number;
beforeEach(() => {
	fx = testDb();
	vi.mocked(getRuntime).mockReturnValue({ db: fx.db } as ReturnType<typeof getRuntime>);
	[home, cellar, attic] = ['Home', 'Cellar', 'Attic'].map((name) => createLocation(fx.db, fx.a, name));
	id = createGame(fx.db, fx.a, {
		title: 'Azul',
		locationId: home,
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3],
		complexity: 'light',
		categories: ['Family'],
		tags: ['Drafting', 'Tiles'],
		newExplainers: ['Anna'],
		note: 'First line\nSecond line',
		estimated: ['minPlayers', 'maxPlayers', 'complexity', 'categories']
	}).id;
});

const game = () => getGame(fx.db, fx.a, id);
const change = (patch: Partial<GameInput>) => updateGame(fx.db, fx.a, id, patch);
const opened = () => formValues(game(), allPlayers(fx.db, fx.a));

/** Sends the form as the browser does; `before` is what it was opened with. */
async function save(values: GameFormValues, changes: Partial<GameFormValues>, before: unknown = values, account = fx.a) {
	const form = new FormData();
	if (values.locationIds.length > 0) form.append('locations', '');
	if (before !== null) form.append('before', typeof before === 'string' ? before : JSON.stringify(before));
	for (const [name, value] of Object.entries({ ...values, ...changes })) {
		for (const entry of Array.isArray(value) ? value : [value]) form.append(name, String(entry).replace(/\n/g, '\r\n'));
	}
	const url = new URL(`https://games.example.org/games/${id}/edit`);
	try {
		return await actions.default({
			locals: { accountId: account },
			params: { id: String(id) },
			request: new Request(url, { method: 'POST', body: form }),
			url
		} as unknown as Parameters<typeof actions.default>[0]);
	} catch (thrown) {
		const { status } = thrown as { status?: number };
		if (status === undefined) throw thrown;
		return { status };
	}
}
const SAVED = { status: 303 };

describe('saving the form of a game that somebody else has changed since it was opened', () => {
	it('keeps the location, the values and the marks of the other change', async () => {
		const form = opened();
		changeLocations(fx.db, fx.a, id, { add: cellar });
		change({ maxPlayers: 5, year: 2017, note: 'New', weight: 2.5, estimated: ['maxPlayers', 'year'] });
		confirmEstimates(fx.db, fx.a, id, ['minPlayers']);
		const other = game();
		expect(await save(form, { title: 'Azul Mini' })).toMatchObject(SAVED);
		expect(game()).toEqual({ ...other, title: 'Azul Mini' });
		expect(other).toMatchObject({ locationIds: [home, cellar], complexity: 'medium', estimated: ['maxPlayers', 'categories', 'year'] });
	});

	it('joins both changes in a list: what each has added stays, what each has removed goes', async () => {
		const form = opened();
		changeLocations(fx.db, fx.a, id, { add: cellar });
		change({ tags: ['Tiles', 'Abstract'], categories: [], bestPlayers: [3, 4], newExplainers: ['Anna', 'Ben'] });
		await save(form, { locationIds: [attic], tags: ['Drafting', 'Solo'], categories: ['Family', 'Party'], bestPlayers: [2, 3], explainers: ['Cem'] });
		expect(game()).toMatchObject({ locationIds: [cellar, attic], tags: ['Abstract', 'Solo'], categories: ['Party'], bestPlayers: [2, 3, 4] });
		const names = listPlayers(fx.db, fx.a).filter((player) => game().explainerIds.includes(player.id)).map(({ name }) => name);
		expect(names).toEqual(['Ben', 'Cem']);
	});

	it('takes the value of the form where both have changed the same field', async () => {
		const form = opened();
		change({ maxPlayers: 5, estimated: ['maxPlayers'] });
		await save(form, { maxPlayers: '6' });
		expect(game()).toMatchObject({ maxPlayers: 6, estimated: ['minPlayers', 'complexity', 'categories'] });
	});

	it('does not create a player again who has got another name', async () => {
		const form = opened();
		renamePlayer(fx.db, fx.a, listPlayers(fx.db, fx.a)[0].id, 'Annika');
		await save(form, { title: 'Azul Mini' });
		expect(allPlayers(fx.db, fx.a).map(({ name }) => name)).toEqual(['Annika']);
	});

	it('leaves the complexity alone if the form did not ask for it because of the number', async () => {
		change({ weight: 1.5 });
		const form = opened();
		change({ weight: null });
		const { complexity: _, ...asked } = form;
		await save(asked as GameFormValues, { title: 'Azul Mini' }, form);
		expect(game()).toMatchObject({ title: 'Azul Mini', weight: null, complexity: 'light' });
	});

	it('gives a rejected form back as it was sent, together with what it was opened with', async () => {
		const form = opened();
		change({ maxPlayers: 5 });
		const before = JSON.stringify(form);
		const answer = await save(form, { title: ' ', maxPlayers: '4' }, before);
		expect(answer).toMatchObject({ status: 400, data: { field: 'title', values: { maxPlayers: '4' }, before } });
		expect(game().maxPlayers).toBe(5);
	});
});

describe('saving the form of a game that nobody else has changed', () => {
	it('stores exactly what the form says, also only another order and emptied fields', async () => {
		await save(opened(), { tags: ['Tiles', 'Drafting'], maxPlayers: '', note: '', explainers: [], categories: [] });
		expect(game()).toMatchObject({
			tags: ['Tiles', 'Drafting'], maxPlayers: null, note: null, explainerIds: [], categories: [], estimated: ['minPlayers', 'complexity']
		});
	});

	it('changes nothing if nothing was changed', async () => {
		const before = game();
		await save(opened(), {});
		expect(game()).toEqual(before);
	});

	it('still rejects what is not a number, at its field', async () => {
		expect(await save(opened(), { maxPlayers: 'four' })).toMatchObject({ status: 400, data: { field: 'maxPlayers' } });
	});

	it('works without a usable starting point, for example from a page opened before an update', async () => {
		for (const before of [null, '', '{', '5', 'null', '[]', '{"tags":5,"title":[],"locationIds":"x"}']) {
			expect(await save(opened(), { title: `Azul ${String(before).length}` }, before)).toMatchObject(SAVED);
			expect(game()).toMatchObject({ title: `Azul ${String(before).length}`, locationIds: [home], tags: ['Drafting', 'Tiles'] });
		}
	});

	it('does not show or change the game of another account', async () => {
		const before = game();
		expect(await save(opened(), { title: 'Mine' }, undefined, fx.b)).toMatchObject({ status: 404 });
		expect(game()).toEqual(before);
	});

	it('an archived game keeps its locations', async () => {
		archiveGame(fx.db, fx.a, id);
		const { locationIds: _, ...form } = opened();
		expect(await save({ ...form, locationIds: [] }, { title: 'Old' })).toMatchObject(SAVED);
		expect(game()).toMatchObject({ title: 'Old', locationIds: [home] });
	});
});
