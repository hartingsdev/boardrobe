import { describe, expect, it } from 'vitest';
import {
	afterLostAnswer,
	chooseCount,
	countAvailable,
	countChoices,
	formValues,
	type GameFormValues,
	inputFromForm,
	keptEstimates,
	mergedValues,
	motifChoices,
	onTopOf,
	posterPreview,
	submittedValues,
	weightComplexity
} from '#lib/games/form.js';
import { expansionFromForm, expansionValues } from '#lib/games/expansion-form.js';
import { PALETTES, posterSvg } from '#lib/games/poster.js';
import { MOTIFS } from '#lib/shared/types.js';
import { createExpansion } from '#lib/server/domain/expansions.js';
import { createGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlayer, listPlayers } from '#lib/server/domain/players.js';
import { expectDomainError } from '../support/domain';
import { testDb } from '../support/db';
import german from '#lib/texts/de/index.js';
import english from '#lib/texts/en/index.js';
import { texts } from '../support/texts';

/** A form; a list becomes several values under the same name, as with the buttons of the player counts. */
function data(values: Record<string, string | (string | number)[]>) {
	const form = new FormData();
	for (const [name, value] of Object.entries(values)) {
		for (const entry of Array.isArray(value) ? value : [value]) form.append(name, String(entry));
	}
	return form;
}

describe('form for games', () => {
	it('turns empty fields into unknown values', () => {
		expect(inputFromForm(data({ title: 'Azul', locations: '', locationIds: ['3'] }))).toEqual({
			title: 'Azul',
			locationIds: [3],
			minPlayers: null,
			maxPlayers: null,
			bestPlayers: [],
			poorPlayers: [],
			minMinutes: null,
			maxMinutes: null,
			complexity: null,
			edition: null,
			year: null,
			description: null,
			minAge: null,
			weight: null,
			bggRating: null,
			bggUrl: null,
			rulesUrl: null,
			categories: [],
			tags: [],
			mode: null,
			feel: [],
			setupMinutes: null,
			explainMinutes: null,
			explainerIds: [],
			newExplainers: [],
			note: null,
			color: null,
			motif: null,
			playedBefore: null
		});
	});

	it('reads all fields', () => {
		expect(
			inputFromForm(
				data({
					title: 'Azul',
					locations: '',
					locationIds: ['3'],
					minPlayers: ' 2 ',
					maxPlayers: '4',
					bestPlayers: ['3', '4'],
					poorPlayers: ['2'],
					minMinutes: '30',
					maxMinutes: '45',
					complexity: 'light',
					categories: ['Tile-laying', ' ', ' Family ', ''],
					note: 'Line 1\r\nLine 2',
					color: '4',
					motif: 'cauldron',
					playedBefore: 'no'
				})
			)
		).toMatchObject({
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'light',
			categories: ['Tile-laying', 'Family'],
			note: 'Line 1\nLine 2',
			color: 4,
			motif: 'cauldron',
			playedBefore: false
		});
	});

	it('reads the further details, decimal numbers also with a comma', () => {
		const input = inputFromForm(
			data({
				title: 'Azul',
				locations: '',
					locationIds: ['3'],
				weight: '2,27',
				bggRating: '7.8',
				mode: 'teams',
				feel: ['tense'],
				setupMinutes: '0',
				explainMinutes: ' 10 ',
				explainers: [' Anna ', '', 'Ben'],
				description: ' Build a\r\nwonder. ',
				edition: ' Second ',
				year: '2020',
				minAge: '10',
				bggUrl: ' https://example.org ',
				rulesUrl: ''
			})
		);
		expect(input).toMatchObject({
			weight: 2.27,
			complexity: 'medium',
			bggRating: 7.8,
			mode: 'teams',
			feel: ['tense'],
			setupMinutes: 0,
			explainMinutes: 10,
			explainerIds: [],
			newExplainers: ['Anna', 'Ben'],
			description: 'Build a wonder.',
			edition: 'Second',
			year: 2020,
			minAge: 10,
			bggUrl: 'https://example.org',
			rulesUrl: null
		});
		// Left to the domain, which decides about the day.
		expect(input).not.toHaveProperty('bggRatedOn');
		expect(['', '0', '6', 'x', '1', '3.0'].map(weightComplexity)).toEqual([null, null, null, null, 'light', 'heavy']);
	});

	it('gives the further details back unchanged, including the marks and the day of the rating', () => {
		const { db, a } = testDb();
		const game = createGame(db, a, {
			title: 'Azul',
			locationId: createLocation(db, a, 'Home'),
			weight: 1.8,
			bggRating: 7.8,
			bggRatedOn: '2026-01-05',
			categories: ['Family', 'Abstract'],
			feel: ['sociable', 'tense'],
			mode: 'competitive',
			explainMinutes: 5,
			explainerIds: [createPlayer(db, a, 'Anna')],
			rulesUrl: 'https://example.org/rules',
			estimated: ['weight', 'categories', 'feel', 'mode']
		});
		// Chosen in another order, as the buttons send it.
		const input = inputFromForm(data({ ...formValues(game, listPlayers(db, a)), feel: ['tense', 'sociable'] }));
		expect(updateGame(db, a, game.id, { ...input, estimated: keptEstimates(game, input) })).toEqual(game);
	});

	it('lets the domain reject wrong numbers with their field', () => {
		const { db, a } = testDb();
		const locationId = String(createLocation(db, a, 'Home'));
		const create = (extra: Record<string, string | string[]>) => () =>
			createGame(db, a, inputFromForm(data({ title: 'Azul', locations: '', locationIds: [locationId], ...extra })));
		expectDomainError(create({ minPlayers: 'two' }), 'invalid', 'minPlayers');
		expectDomainError(create({ maxMinutes: '0x10' }), 'invalid', 'maxMinutes');
		expectDomainError(create({ bestPlayers: ['3', 'three'] }), 'invalid', 'bestPlayers');
		expectDomainError(create({ poorPlayers: ['0'] }), 'invalid', 'poorPlayers');
		expectDomainError(create({ locationIds: [] }), 'invalid', 'locationIds');
		expectDomainError(create({ title: ' ' }), 'invalid', 'title');
		expectDomainError(create({ motif: 'dragon' }), 'invalid', 'motif');
		expectDomainError(create({ weight: 'two' }), 'invalid', 'weight');
		expectDomainError(create({ bggRating: '7.8.1' }), 'invalid', 'bggRating');
		expectDomainError(create({ year: '20.5' }), 'invalid', 'year');
		expectDomainError(create({ rulesUrl: 'example.org' }), 'invalid', 'rulesUrl');
		expectDomainError(create({ categories: ['a,b'] }), 'invalid', 'categories');
	});

	it('keeps “estimated” only for fields that come back unchanged', () => {
		const { db, a } = testDb();
		const locationId = createLocation(db, a, 'Home');
		const game = createGame(db, a, {
			title: 'Azul',
			locationId,
			minPlayers: 2,
			maxPlayers: 4,
			categories: ['Tile-laying', 'Family'],
			playedBefore: true,
			color: 2,
			motif: 'tiles',
			estimated: ['minPlayers', 'maxPlayers', 'categories']
		});
		const save = (changes: Record<string, string | string[]>) => {
			const input = inputFromForm(data({ ...formValues(game, listPlayers(db, a)), ...changes }));
			return updateGame(db, a, game.id, { ...input, estimated: keptEstimates(game, input) });
		};
		expect(save({ title: 'Azul Mini' })).toEqual({ ...game, title: 'Azul Mini' });
		expect(save({ maxPlayers: '5' }).estimated).toEqual(['minPlayers', 'categories']);
		expect(save({ categories: ['Tile-laying'] }).estimated).toEqual(['minPlayers', 'maxPlayers']);
		expect(save({ minPlayers: '' }).estimated).toEqual(['maxPlayers', 'categories']);
	});

	it('lets the domain reject lists that do not go together', () => {
		const { db, a } = testDb();
		const locationId = String(createLocation(db, a, 'Home'));
		const create = (extra: Record<string, string | string[]>) => () =>
			createGame(db, a, inputFromForm(data({ title: 'Azul', locations: '', locationIds: [locationId], ...extra })));
		expectDomainError(create({ bestPlayers: ['3'], poorPlayers: ['3'] }), 'invalid', 'poorPlayers');
		expectDomainError(create({ maxPlayers: '4', bestPlayers: ['5'] }), 'invalid', 'bestPlayers');
	});

	it('translates the lists for the form and back without sharing the list of the game', () => {
		const { db, a } = testDb();
		const game = createGame(db, a, {
			title: 'Azul',
			locationId: createLocation(db, a, 'Home'),
			bestPlayers: [3, 12],
			poorPlayers: [2]
		});
		const values = formValues(game, listPlayers(db, a));
		expect(values).toMatchObject({ bestPlayers: [3, 12], poorPlayers: [2] });
		expect(values.bestPlayers).not.toBe(game.bestPlayers);
		expect(inputFromForm(data({ ...values, locationId: '1' }))).toMatchObject({
			bestPlayers: [3, 12],
			poorPlayers: [2]
		});
	});

	it('writes and reads decimal places as the language does', () => {
		const { db, a } = testDb();
		const game = createGame(db, a, { title: 'Azul', locationId: createLocation(db, a, 'Home'), weight: 2.27, bggRating: 7.8 });
		const values = formValues(game, [], german.formats.decimal);
		expect(values).toMatchObject({ weight: '2,27', bggRating: '7,8' });
		expect(formValues(game, [], english.formats.decimal)).toEqual(formValues(game, []));
		expect(inputFromForm(data({ ...values, locationId: '1' }))).toMatchObject({ weight: 2.27, bggRating: 7.8 });
		// Opened in English, sent after the change to German, while somebody else set another rating: theirs stays.
		const before = formValues(game, []);
		const stored = { ...values, bggRating: '8,1' };
		expect(onTopOf(stored, before, data({ ...before, locations: '' })).get('bggRating')).toBe('8,1');
		expect(onTopOf(values, before, data({ ...before, bggRating: '9', locations: '' })).get('bggRating')).toBe('9');
	});

	it('fills the form again with the submitted lists after an error; what is unreadable is dropped', () => {
		const values = submittedValues(data({ title: 'Azul', bestPlayers: ['4', 'x', '3', '2.5'], poorPlayers: [] }));
		expect(values).toMatchObject({ title: 'Azul', bestPlayers: [4, 3], poorPlayers: [] });
		expect(submittedValues()).toMatchObject({ bestPlayers: [], poorPlayers: [] });
	});

	it('keeps “estimated” for the lists only if they come back unchanged, whatever their order', () => {
		const { db, a } = testDb();
		const game = createGame(db, a, {
			title: 'Azul',
			locationId: createLocation(db, a, 'Home'),
			minPlayers: 2,
			maxPlayers: 6,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers']
		});
		const save = (changes: Record<string, string | number[]>) => {
			const input = inputFromForm(data({ ...formValues(game, listPlayers(db, a)), ...changes }));
			return updateGame(db, a, game.id, { ...input, estimated: keptEstimates(game, input) });
		};
		expect(save({ title: 'Azul Mini' }).estimated).toEqual(['bestPlayers', 'poorPlayers']);
		expect(save({ bestPlayers: [4, 3] }).estimated).toEqual(['bestPlayers', 'poorPlayers']);
		expect(save({ bestPlayers: [3, 4, 5] }).estimated).toEqual(['poorPlayers']);
		expect(save({ poorPlayers: [] }).estimated).toEqual(['bestPlayers']);
		expect(save({ poorPlayers: [5] }).estimated).toEqual(['bestPlayers']);
		expect(save({ maxPlayers: '8' }).estimated).toEqual(['bestPlayers', 'poorPlayers']);
	});

	it('gives no location for archived games', () => {
		expect(inputFromForm(data({ title: 'Azul' }))).not.toHaveProperty('locationId');
	});
});

describe('motif and colour in the form', () => {
	it('offers every motif once, labelled in English and sorted by label', () => {
		expect(motifChoices(texts).map(({ value }) => value).sort()).toEqual([...MOTIFS].sort());
		const labels = motifChoices(texts).map(({ label }) => label);
		expect(labels).toEqual(expect.arrayContaining(['Dice', 'Gem']));
		expect(labels).toEqual([...labels].sort(new Intl.Collator('en').compare));
		expect(new Set(labels).size).toBe(MOTIFS.length);
	});

	it('has a name for every palette', () => {
		expect(texts.gameForm.colours).toEqual(['Yellow', 'Light blue', 'Orange', 'Night blue', 'Light green', 'Pink', 'Teal', 'Lilac']);
		expect(texts.gameForm.colours).toHaveLength(PALETTES.length);
	});
});

describe('posterPreview', () => {
	it.each([
		{ title: '  The  Game ', categories: ['Family', 'Dice game'] },
		{ title: 'Azul', categories: ['Tile-laying'], motif: 'train' },
		{ title: 'Azul', color: '4' },
		{ title: 'Azul' }
	])('shows the poster that will be saved while you are still typing: %j', (changes) => {
		const { db, a } = testDb();
		const values = { ...submittedValues(), locationIds: [createLocation(db, a, 'Home')], ...changes };
		const game = createGame(db, a, inputFromForm(data({ ...values, locations: '' })));
		expect(posterSvg(posterPreview(values, game.id))).toBe(posterSvg(game));
	});

	it.each([{ color: '99' }, { color: '0' }, { color: '1.5' }, { color: 'red' }, { motif: 'dragon' }, { motif: 'constructor' }])(
		'shows the poster without the value for unknown values: %j',
		(wrong) => {
			const preview = posterPreview({ ...submittedValues(), title: 'Azul', ...wrong }, 3);
			expect(preview).toMatchObject({ motif: null, color: null });
			expect(posterSvg(preview)).toContain('<svg');
		}
	);

	it('copes with an empty form', () => {
		expect(posterPreview(submittedValues(), 0)).toEqual({ id: 0, title: '', categories: [], tags: [], motif: null, color: null });
	});
});

describe('player counts in the form', () => {
	const none = { minPlayers: '', maxPlayers: '', bestPlayers: [], poorPlayers: [] };

	it('offers 1 to 8 and keeps saved numbers above them, ascending and once', () => {
		expect(countChoices()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(countChoices([12, 3], [9, 12])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12]);
	});

	it('selects a number in a list, in order, and takes it out of the other', () => {
		expect(chooseCount({ bestPlayers: [4], poorPlayers: [3, 5] }, 'bestPlayers', 3, true)).toEqual({
			bestPlayers: [3, 4],
			poorPlayers: [5]
		});
		expect(chooseCount({ bestPlayers: [4], poorPlayers: [3, 5] }, 'poorPlayers', 4, true)).toEqual({
			bestPlayers: [],
			poorPlayers: [3, 4, 5]
		});
		expect(chooseCount({ bestPlayers: [3, 4], poorPlayers: [] }, 'bestPlayers', 3, true)).toEqual({
			bestPlayers: [3, 4],
			poorPlayers: []
		});
	});

	it('deselects a number without touching the other list', () => {
		expect(chooseCount({ bestPlayers: [3, 4], poorPlayers: [2] }, 'bestPlayers', 3, false)).toEqual({
			bestPlayers: [4],
			poorPlayers: [2]
		});
		expect(chooseCount({ bestPlayers: [3, 4], poorPlayers: [2] }, 'poorPlayers', 4, false)).toEqual({
			bestPlayers: [3, 4],
			poorPlayers: [2]
		});
	});

	it('does not change the lists passed in', () => {
		const values = { bestPlayers: [4], poorPlayers: [3] };
		chooseCount(values, 'bestPlayers', 3, true);
		expect(values).toEqual({ bestPlayers: [4], poorPlayers: [3] });
	});

	it('allows every number without a known player count', () => {
		for (const count of [1, 5, 8, 12]) expect(countAvailable(none, 'bestPlayers', count)).toBe(true);
	});

	it('limits to the allowed player count, even if only one limit is known', () => {
		const range = (minPlayers: string, maxPlayers: string) => ({ ...none, minPlayers, maxPlayers });
		const open = (values: ReturnType<typeof range>) =>
			[1, 2, 3, 4, 5, 6, 7, 8].filter((count) => countAvailable(values, 'bestPlayers', count));
		expect(open(range('2', '4'))).toEqual([2, 3, 4]);
		expect(open(range('3', ''))).toEqual([3, 4, 5, 6, 7, 8]);
		expect(open(range('', '2'))).toEqual([1, 2]);
		expect(open(range('4', '4'))).toEqual([4]);
	});

	it('treats an empty or unreadable player count field as unknown', () => {
		expect(countAvailable({ ...none, minPlayers: 'two', maxPlayers: ' ' }, 'poorPlayers', 7)).toBe(true);
		expect(countAvailable({ ...none, minPlayers: ' 3 ', maxPlayers: '4' }, 'poorPlayers', 2)).toBe(false);
	});

	it('keeps an already chosen number outside the limits available, so that it can be deselected', () => {
		const values = { minPlayers: '2', maxPlayers: '4', bestPlayers: [6], poorPlayers: [] };
		expect(countAvailable(values, 'bestPlayers', 6)).toBe(true);
		expect(countAvailable(values, 'poorPlayers', 6)).toBe(false);
	});
});

describe('player counts in the forms', () => {
	it('take up to 999 for a game and an expansion and name the limit beyond it', () => {
		const { db, a } = testDb();
		const values = { ...submittedValues(), title: 'Crowd', locationIds: [createLocation(db, a, 'Home')], minPlayers: '100', maxPlayers: '999' };
		const submitted = (changes: object = {}) => inputFromForm(data({ ...values, ...changes, locations: '' }));
		const game = createGame(db, a, submitted());
		expect(formValues(game, [])).toMatchObject({ minPlayers: '100', maxPlayers: '999' });
		const expansion = (maxPlayers: string) =>
			createExpansion(db, a, game.id, expansionFromForm(data({ ...expansionValues(), name: `Up to ${maxPlayers}`, maxPlayers })));
		expect(expansion('999').maxPlayers).toBe(999);
		const message = 'The number of players must be a whole number from 1 to 999.';
		expect(() => createGame(db, a, submitted({ maxPlayers: '1000' }))).toThrow(message);
		expect(() => expansion('1000')).toThrow(message);
	});
});

describe('afterLostAnswer', () => {
	const values = (patch: Partial<GameFormValues>): GameFormValues => ({ ...submittedValues(), ...patch });
	const before = values({ title: 'Azul', tags: ['A', 'B'], note: 'Old' });
	const attempt = values({ title: 'Azul Mini', tags: ['B', 'C'], note: 'Old' });

	it('changes nothing if the same is sent again: a change by others still survives in untouched fields', () => {
		expect(afterLostAnswer(before, attempt, attempt)).toEqual(before);
	});

	it('takes back an attempt that was saved after all, and does no harm if it was not', () => {
		const start = afterLostAnswer(before, attempt, before);
		for (const stored of [attempt, before]) expect(mergedValues(stored, start as GameFormValues, before)).toMatchObject({ title: 'Azul', tags: expect.arrayContaining(['A', 'B']), note: 'Old' });
		expect(mergedValues(attempt, start as GameFormValues, before).tags).toHaveLength(2);
	});

	it('looks at every entry of a list on its own, whatever its spelling', () => {
		const mine = values({ ...attempt, tags: ['B'] });
		const start = afterLostAnswer(before, attempt, mine) as GameFormValues;
		// The attempt was saved, and somebody else has added D.
		expect(mergedValues(values({ ...attempt, tags: ['B', 'c', 'D'] }), start, mine).tags).toEqual(['B', 'D']);
	});
});
