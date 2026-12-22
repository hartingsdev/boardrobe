import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formValues, type GameFormValues } from '#lib/games/form.js';
import type { GameInput } from '#lib/shared/types.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { archiveGame, changeLocations, confirmEstimates, createGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { allPlayers, listPlayers, renamePlayer } from '#lib/server/domain/players.js';
import { getRuntime } from '#lib/server/runtime.js';
import { actions } from '../../src/routes/(app)/games/[id]/edit/+page.server';
import { inEnglish } from '../support/texts';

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
	if (values.locationIds.length > 0 || changes.locationIds?.length) form.append('locations', '');
	if (before !== null) form.append('before', typeof before === 'string' ? before : JSON.stringify(before));
	for (const [name, value] of Object.entries({ ...values, ...changes })) {
		for (const entry of Array.isArray(value) ? value : [value]) form.append(name, String(entry).replace(/\n/g, '\r\n'));
	}
	const url = new URL(`https://games.example.org/games/${id}/edit`);
	try {
		return await actions.default({
			locals: { ...inEnglish, owner: account },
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

	it.each([
		['a limit of the other change', { minPlayers: 5, maxPlayers: 6, bestPlayers: [] }, { maxPlayers: '3' }, { minPlayers: '5', maxPlayers: '3' }, { minPlayers: '2' }],
		['the last location', {}, { locationIds: [] }, { locationIds: [] }, {}],
		['a number in both lists', { bestPlayers: [], poorPlayers: [4] }, { bestPlayers: [3, 4] }, { bestPlayers: [4], poorPlayers: [4] }, { poorPlayers: [] }],
		[
			'too many tags',
			{ tags: ['Drafting', 'Tiles', ...Array.from({ length: 18 }, (_, n) => `Tag ${n}`)] },
			{ tags: ['Drafting', 'Tiles', 'Mine'] },
			{ tags: ['Drafting', 'Tiles', ...Array.from({ length: 18 }, (_, n) => `Tag ${n}`), 'Mine'] },
			{ tags: ['Mine'] }
		]
	] as [string, Partial<GameInput>, Partial<GameFormValues>, Partial<GameFormValues>, Partial<GameFormValues>][])(
		'gives back what is really stored together with the change, so that it can be put right: %s',
		async (_, other, mine, shown, fix) => {
			const form = opened();
			change(other);
			const stored = opened();
			const answer = await save(form, mine);
			expect(answer).toMatchObject({ status: 400, data: { values: shown } });
			expect(game()).toMatchObject(other);
			const { values, before } = (answer as unknown as { data: { values: GameFormValues; before: string } }).data;
			expect(JSON.parse(before)).toEqual(stored);
			const put = Object.keys(fix).length > 0 ? fix : { locationIds: [attic] };
			expect(await save(values, put, before)).toMatchObject(SAVED);
			expect(formValues(game(), allPlayers(fx.db, fx.a))).toMatchObject({ ...shown, ...put });
		}
	);

	it('takes complexity and number together: the choice in the form wins over a number set elsewhere', async () => {
		const form = opened();
		change({ weight: 3.5 });
		await save(form, { complexity: 'medium' });
		expect(game()).toMatchObject({ complexity: 'medium', weight: null });
	});

	it('takes complexity and number together: a number in the form wins over a choice made elsewhere', async () => {
		const form = opened();
		change({ complexity: 'heavy' });
		await save(form, { weight: '2.5' });
		expect(game()).toMatchObject({ complexity: 'medium', weight: 2.5 });
	});

	it('takes complexity and number together: whoever empties the number keeps the level they saw', async () => {
		change({ weight: 2.5 });
		const form = opened();
		change({ weight: 3.5 });
		await save(form, { weight: '' });
		expect(game()).toMatchObject({ complexity: 'medium', weight: null });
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

	it('treats a tampered starting point as missing', async () => {
		const nested = '['.repeat(100_000) + ']'.repeat(100_000);
		for (const before of ['{"tags":[{"toString":1}]}', `{"tags":${nested}}`, `{"title":${nested}}`, nested, '{"locationIds":["x"]}', '{"title":{"a":1}}', '{"__proto__":[1]}']) {
			expect(await save(opened(), { title: `Azul ${before.length}` }, before)).toMatchObject(SAVED);
			expect(game()).toMatchObject({ title: `Azul ${before.length}`, locationIds: [home], tags: ['Drafting', 'Tiles'] });
		}
	});

	it('gives a rejected form back as it was sent', async () => {
		const form = opened();
		const answer = await save(form, { title: ' ', maxPlayers: '4', tags: ['Tiles'] });
		expect(answer).toMatchObject({ status: 400, data: { field: 'title', values: { title: ' ', maxPlayers: '4', tags: ['Tiles'] }, before: JSON.stringify(form) } });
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
