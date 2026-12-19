import { describe, expect, it } from 'vitest';
import {
	chooseCount,
	COLOR_NAMES,
	countAvailable,
	countChoices,
	formValues,
	inputFromForm,
	keptEstimates,
	MOTIF_CHOICES,
	posterPreview,
	submittedValues
} from '#lib/games/form.js';
import { PALETTES, posterSvg } from '#lib/games/poster.js';
import { MOTIFS } from '#lib/games/types.js';
import { createGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { expectDomainError } from '../support/domain';
import { testDb } from '../support/db';

/** Ein Formular; eine Liste wird zu mehreren Werten unter demselben Namen, wie bei den Knöpfen der Personenzahlen. */
function data(values: Record<string, string | (string | number)[]>) {
	const form = new FormData();
	for (const [name, value] of Object.entries(values)) {
		for (const entry of Array.isArray(value) ? value : [value]) form.append(name, String(entry));
	}
	return form;
}

describe('Formular für Spiele', () => {
	it('macht aus leeren Feldern unbekannte Angaben', () => {
		expect(inputFromForm(data({ title: 'Azul', locationId: '3' }))).toEqual({
			title: 'Azul',
			locationId: 3,
			minPlayers: null,
			maxPlayers: null,
			bestPlayers: [],
			poorPlayers: [],
			minMinutes: null,
			maxMinutes: null,
			complexity: null,
			tags: [],
			note: null,
			color: null,
			motif: null,
			playedBefore: null
		});
	});

	it('liest alle Felder', () => {
		expect(
			inputFromForm(
				data({
					title: 'Azul',
					locationId: '3',
					minPlayers: ' 2 ',
					maxPlayers: '4',
					bestPlayers: ['3', '4'],
					poorPlayers: ['2'],
					minMinutes: '30',
					maxMinutes: '45',
					complexity: 'leicht',
					tags: 'Legespiel, , Familie ,',
					note: 'Zeile 1\r\nZeile 2',
					color: '4',
					motif: 'kessel',
					playedBefore: 'nein'
				})
			)
		).toMatchObject({
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'leicht',
			tags: ['Legespiel', 'Familie'],
			note: 'Zeile 1\nZeile 2',
			color: 4,
			motif: 'kessel',
			playedBefore: false
		});
	});

	it('lässt die Domäne falsche Zahlen mit Feld ablehnen', () => {
		const { db, a } = testDb();
		const locationId = String(createLocation(db, a, 'Zuhause'));
		const create = (extra: Record<string, string | string[]>) => () =>
			createGame(db, a, inputFromForm(data({ title: 'Azul', locationId, ...extra })));
		expectDomainError(create({ minPlayers: 'zwei' }), 'invalid', 'minPlayers');
		expectDomainError(create({ maxMinutes: '0x10' }), 'invalid', 'maxMinutes');
		expectDomainError(create({ bestPlayers: ['3', 'drei'] }), 'invalid', 'bestPlayers');
		expectDomainError(create({ poorPlayers: ['0'] }), 'invalid', 'poorPlayers');
		expectDomainError(create({ locationId: '' }), 'invalid', 'locationId');
		expectDomainError(create({ title: ' ' }), 'invalid', 'title');
		expectDomainError(create({ motif: 'drache' }), 'invalid', 'motif');
	});

	it('behält „geschätzt“ nur bei Feldern, die unverändert zurückkommen', () => {
		const { db, a } = testDb();
		const locationId = createLocation(db, a, 'Zuhause');
		const game = createGame(db, a, {
			title: 'Azul',
			locationId,
			minPlayers: 2,
			maxPlayers: 4,
			tags: ['Legespiel', 'Familie'],
			playedBefore: true,
			color: 2,
			motif: 'fliesen',
			estimated: ['minPlayers', 'maxPlayers', 'tags']
		});
		const save = (changes: Record<string, string>) => {
			const input = inputFromForm(data({ ...formValues(game), ...changes }));
			return updateGame(db, a, game.id, { ...input, estimated: keptEstimates(game, input) });
		};
		expect(save({ title: 'Azul Mini' })).toEqual({ ...game, title: 'Azul Mini' });
		expect(save({ maxPlayers: '5' }).estimated).toEqual(['minPlayers', 'tags']);
		expect(save({ tags: 'Legespiel' }).estimated).toEqual(['minPlayers', 'maxPlayers']);
		expect(save({ minPlayers: '' }).estimated).toEqual(['maxPlayers', 'tags']);
	});

	it('lässt die Domäne Listen ablehnen, die nicht zusammenpassen', () => {
		const { db, a } = testDb();
		const locationId = String(createLocation(db, a, 'Zuhause'));
		const create = (extra: Record<string, string | string[]>) => () =>
			createGame(db, a, inputFromForm(data({ title: 'Azul', locationId, ...extra })));
		expectDomainError(create({ bestPlayers: ['3'], poorPlayers: ['3'] }), 'invalid', 'poorPlayers');
		expectDomainError(create({ maxPlayers: '4', bestPlayers: ['5'] }), 'invalid', 'bestPlayers');
	});

	it('übersetzt die Listen für das Formular und zurück, ohne die Liste des Spiels zu teilen', () => {
		const { db, a } = testDb();
		const game = createGame(db, a, {
			title: 'Azul',
			locationId: createLocation(db, a, 'Zuhause'),
			bestPlayers: [3, 12],
			poorPlayers: [2]
		});
		const values = formValues(game);
		expect(values).toMatchObject({ bestPlayers: [3, 12], poorPlayers: [2] });
		expect(values.bestPlayers).not.toBe(game.bestPlayers);
		expect(inputFromForm(data({ ...values, locationId: '1' }))).toMatchObject({
			bestPlayers: [3, 12],
			poorPlayers: [2]
		});
	});

	it('füllt das Formular nach einem Fehler wieder mit den gesendeten Listen; Unlesbares entfällt', () => {
		const values = submittedValues(data({ title: 'Azul', bestPlayers: ['4', 'x', '3', '2.5'], poorPlayers: [] }));
		expect(values).toMatchObject({ title: 'Azul', bestPlayers: [4, 3], poorPlayers: [] });
		expect(submittedValues()).toMatchObject({ bestPlayers: [], poorPlayers: [] });
	});

	it('behält „geschätzt“ bei den Listen nur, wenn sie unverändert zurückkommen, gleich in welcher Reihenfolge', () => {
		const { db, a } = testDb();
		const game = createGame(db, a, {
			title: 'Azul',
			locationId: createLocation(db, a, 'Zuhause'),
			minPlayers: 2,
			maxPlayers: 6,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers']
		});
		const save = (changes: Record<string, string | number[]>) => {
			const input = inputFromForm(data({ ...formValues(game), ...changes }));
			return updateGame(db, a, game.id, { ...input, estimated: keptEstimates(game, input) });
		};
		expect(save({ title: 'Azul Mini' }).estimated).toEqual(['bestPlayers', 'poorPlayers']);
		expect(save({ bestPlayers: [4, 3] }).estimated).toEqual(['bestPlayers', 'poorPlayers']);
		expect(save({ bestPlayers: [3, 4, 5] }).estimated).toEqual(['poorPlayers']);
		expect(save({ poorPlayers: [] }).estimated).toEqual(['bestPlayers']);
		expect(save({ poorPlayers: [5] }).estimated).toEqual(['bestPlayers']);
		expect(save({ maxPlayers: '8' }).estimated).toEqual(['bestPlayers', 'poorPlayers']);
	});

	it('nennt bei archivierten Spielen keinen Standort', () => {
		expect(inputFromForm(data({ title: 'Azul' }))).not.toHaveProperty('locationId');
	});
});

describe('Motiv und Farbe im Formular', () => {
	it('bietet jedes Motiv einmal an, deutsch benannt und nach Namen geordnet', () => {
		expect(MOTIF_CHOICES.map(({ value }) => value).sort()).toEqual([...MOTIFS].sort());
		const labels = MOTIF_CHOICES.map(({ label }) => label);
		expect(labels).toEqual(expect.arrayContaining(['Würfel', 'Edelstein']));
		expect(labels).toEqual([...labels].sort(new Intl.Collator('de').compare));
		expect(new Set(labels).size).toBe(MOTIFS.length);
	});

	it('nennt zu jedem Farbsatz einen Namen', () => {
		expect(COLOR_NAMES).toEqual(['Gelb', 'Hellblau', 'Orange', 'Nachtblau', 'Hellgrün', 'Rosa', 'Petrol', 'Flieder']);
		expect(COLOR_NAMES).toHaveLength(PALETTES.length);
	});
});

describe('posterPreview', () => {
	it.each([
		{ title: '  Das  Spiel ', tags: 'Familie, Würfelspiel' },
		{ title: 'Azul', tags: ' ,Legespiel,', motif: 'zug' },
		{ title: 'Azul', color: '4' },
		{ title: 'Azul' }
	])('zeigt schon beim Tippen das Plakat, das gespeichert entsteht: %j', (changes) => {
		const { db, a } = testDb();
		const locationId = String(createLocation(db, a, 'Zuhause'));
		const values = { ...submittedValues(), locationId, ...changes };
		const game = createGame(db, a, inputFromForm(data(values)));
		expect(posterSvg(posterPreview(values, game.id))).toBe(posterSvg(game));
	});

	it.each([{ color: '99' }, { color: '0' }, { color: '1.5' }, { color: 'rot' }, { motif: 'drache' }, { motif: 'constructor' }])(
		'zeigt für unbekannte Werte das Plakat ohne Angabe: %j',
		(wrong) => {
			const preview = posterPreview({ ...submittedValues(), title: 'Azul', ...wrong }, 3);
			expect(preview).toMatchObject({ motif: null, color: null });
			expect(posterSvg(preview)).toContain('<svg');
		}
	);

	it('kommt mit leerem Formular aus', () => {
		expect(posterPreview(submittedValues(), 0)).toEqual({ id: 0, title: '', tags: [], motif: null, color: null });
	});
});

describe('Personenzahlen im Formular', () => {
	const none = { minPlayers: '', maxPlayers: '', bestPlayers: [], poorPlayers: [] };

	it('bietet 1 bis 8 an und behält gespeicherte Zahlen darüber, aufsteigend und einmal', () => {
		expect(countChoices()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(countChoices([12, 3], [9, 12])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12]);
	});

	it('wählt eine Zahl in einer Liste, geordnet, und nimmt sie aus der anderen', () => {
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

	it('wählt eine Zahl ab, ohne die andere Liste anzufassen', () => {
		expect(chooseCount({ bestPlayers: [3, 4], poorPlayers: [2] }, 'bestPlayers', 3, false)).toEqual({
			bestPlayers: [4],
			poorPlayers: [2]
		});
		expect(chooseCount({ bestPlayers: [3, 4], poorPlayers: [2] }, 'poorPlayers', 4, false)).toEqual({
			bestPlayers: [3, 4],
			poorPlayers: [2]
		});
	});

	it('verändert die übergebenen Listen nicht', () => {
		const values = { bestPlayers: [4], poorPlayers: [3] };
		chooseCount(values, 'bestPlayers', 3, true);
		expect(values).toEqual({ bestPlayers: [4], poorPlayers: [3] });
	});

	it('lässt ohne bekannte Spielerzahl jede Zahl zu', () => {
		for (const count of [1, 5, 8, 12]) expect(countAvailable(none, 'bestPlayers', count)).toBe(true);
	});

	it('begrenzt auf die erlaubte Spielerzahl, auch wenn nur eine Grenze bekannt ist', () => {
		const range = (minPlayers: string, maxPlayers: string) => ({ ...none, minPlayers, maxPlayers });
		const open = (values: ReturnType<typeof range>) =>
			[1, 2, 3, 4, 5, 6, 7, 8].filter((count) => countAvailable(values, 'bestPlayers', count));
		expect(open(range('2', '4'))).toEqual([2, 3, 4]);
		expect(open(range('3', ''))).toEqual([3, 4, 5, 6, 7, 8]);
		expect(open(range('', '2'))).toEqual([1, 2]);
		expect(open(range('4', '4'))).toEqual([4]);
	});

	it('behandelt ein leeres oder unlesbares Feld der Spielerzahl wie unbekannt', () => {
		expect(countAvailable({ ...none, minPlayers: 'zwei', maxPlayers: ' ' }, 'poorPlayers', 7)).toBe(true);
		expect(countAvailable({ ...none, minPlayers: ' 3 ', maxPlayers: '4' }, 'poorPlayers', 2)).toBe(false);
	});

	it('lässt eine schon gewählte Zahl außerhalb der Grenzen wählbar, damit sie sich abwählen lässt', () => {
		const values = { minPlayers: '2', maxPlayers: '4', bestPlayers: [6], poorPlayers: [] };
		expect(countAvailable(values, 'bestPlayers', 6)).toBe(true);
		expect(countAvailable(values, 'poorPlayers', 6)).toBe(false);
	});
});
