import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';

describe('DomainError', () => {
	it('ist ein Error mit Code, Meldung und optionalem Feld', () => {
		const error = new DomainError('invalid', 'Gib einen Titel ein.', 'title');
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe('DomainError');
		expect(error.code).toBe('invalid');
		expect(error.message).toBe('Gib einen Titel ein.');
		expect(error.field).toBe('title');
		expect(new DomainError('not_found', 'Weg.').field).toBeUndefined();
	});
});

describe('parseInput', () => {
	const schema = z.strictObject({
		name: z.string({ error: 'Der Name muss Text sein.' }),
		nested: z.object({ n: z.number({ error: 'n muss eine Zahl sein.' }) }).optional()
	});

	it('liefert den geprüften Wert', () => {
		expect(parseInput(schema, { name: 'x' })).toEqual({ name: 'x' });
	});

	it('macht aus dem ersten Fehler einen invalid-Fehler mit Feld und Meldung des Schemas', () => {
		expect(() => parseInput(schema, { name: 3 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'name', message: 'Der Name muss Text sein.' })
		);
		expect(() => parseInput(schema, { name: 'x', nested: { n: 'a' } })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'nested' })
		);
	});

	it('nennt bei unbekannten Feldern das erste als Feld', () => {
		expect(() => parseInput(schema, { name: 'x', extra: 1, more: 2 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'extra' })
		);
	});
});
