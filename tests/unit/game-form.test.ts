import { describe, expect, it } from 'vitest';
import { formValues, inputFromForm } from '#lib/games/form.js';
import { createGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { expectDomainError } from '../support/domain';
import { testDb } from '../support/db';

function data(values: Record<string, string>) {
	const form = new FormData();
	for (const [name, value] of Object.entries(values)) form.append(name, value);
	return form;
}

describe('Formular für Spiele', () => {
	it('macht aus leeren Feldern unbekannte Angaben', () => {
		expect(inputFromForm(data({ title: 'Azul', locationId: '3' }))).toEqual({
			title: 'Azul',
			locationId: 3,
			minPlayers: null,
			maxPlayers: null,
			minMinutes: null,
			maxMinutes: null,
			complexity: null,
			tags: [],
			note: null,
			color: null,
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
					minMinutes: '30',
					maxMinutes: '45',
					complexity: 'leicht',
					tags: 'Legespiel, , Familie ,',
					note: 'Zeile 1\r\nZeile 2',
					color: '4',
					playedBefore: 'nein'
				})
			)
		).toMatchObject({
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'leicht',
			tags: ['Legespiel', 'Familie'],
			note: 'Zeile 1\nZeile 2',
			color: 4,
			playedBefore: false
		});
	});

	it('lässt die Domäne falsche Zahlen mit Feld ablehnen', () => {
		const { db, a } = testDb();
		const locationId = String(createLocation(db, a, 'Zuhause'));
		const create = (extra: Record<string, string>) => () =>
			createGame(db, a, inputFromForm(data({ title: 'Azul', locationId, ...extra })));
		expectDomainError(create({ minPlayers: 'zwei' }), 'invalid', 'minPlayers');
		expectDomainError(create({ maxMinutes: '0x10' }), 'invalid', 'maxMinutes');
		expectDomainError(create({ locationId: '' }), 'invalid', 'locationId');
		expectDomainError(create({ title: ' ' }), 'invalid', 'title');
	});

	it('kommt unverändert zurück und macht Geschätztes zu eigenen Angaben', () => {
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
			estimated: ['maxPlayers', 'tags']
		});
		const input = inputFromForm(data(formValues(game)));
		expect(updateGame(db, a, game.id, input)).toEqual({ ...game, estimated: [] });
	});

	it('nennt bei archivierten Spielen keinen Standort', () => {
		expect(inputFromForm(data({ title: 'Azul' }))).not.toHaveProperty('locationId');
	});
});
