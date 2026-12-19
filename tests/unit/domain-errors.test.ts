import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DomainError, parseInput, strict, strictFilters } from '#lib/server/domain/errors.js';

describe('DomainError', () => {
	it('is an Error with code, message and optional field', () => {
		const error = new DomainError('invalid', 'Enter a title.', 'title');
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe('DomainError');
		expect(error.code).toBe('invalid');
		expect(error.message).toBe('Enter a title.');
		expect(error.field).toBe('title');
		expect(new DomainError('not_found', 'Gone.').field).toBeUndefined();
	});
});

describe('parseInput', () => {
	const schema = z.strictObject({
		name: z.string({ error: 'The name must be text.' }),
		nested: z.object({ n: z.number({ error: 'n must be a number.' }) }).optional()
	});

	it('returns the checked value', () => {
		expect(parseInput(schema, { name: 'x' })).toEqual({ name: 'x' });
	});

	it('turns the first error into an invalid error with the field and message of the schema', () => {
		expect(() => parseInput(schema, { name: 3 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'name', message: 'The name must be text.' })
		);
		expect(() => parseInput(schema, { name: 'x', nested: { n: 'a' } })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'nested' })
		);
	});

	it('names the first of several unknown fields as the field', () => {
		expect(() => parseInput(schema, { name: 'x', extra: 1, more: 2 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'extra' })
		);
	});
});

describe('strict', () => {
	const schema = strict({ name: z.string({ error: 'The name must be text.' }) });

	it('checks like a strict object', () => {
		expect(parseInput(schema, { name: 'x' })).toEqual({ name: 'x' });
		expect(() => parseInput(schema, { name: 3 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'name', message: 'The name must be text.' })
		);
	});

	it('names unknown fields in a readable message, with the first one as the field', () => {
		expect(() => parseInput(schema, { name: 'x', extra: 1, more: 2 })).toThrow(
			expect.objectContaining({
				code: 'invalid',
				field: 'extra',
				message: 'Unknown field: extra, more.'
			})
		);
	});

	it.each([[null], ['x'], [5], [[]]])('demands an object, not %j', (value) => {
		expect(() => parseInput(schema, value)).toThrow(
			expect.objectContaining({ code: 'invalid', message: 'The details must be given as an object.' })
		);
	});
});

describe('strictFilters', () => {
	const schema = strictFilters({ text: z.string({ error: 'The search text must be text.' }).optional() });

	it('checks like a strict object and lets every filter be left out', () => {
		expect(parseInput(schema, {})).toEqual({});
		expect(parseInput(schema, { text: 'x' })).toEqual({ text: 'x' });
		expect(() => parseInput(schema, { text: 3 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'text', message: 'The search text must be text.' })
		);
	});

	it('names unknown filters in a readable message, with the first one as the field', () => {
		expect(() => parseInput(schema, { extra: 1, more: 2 })).toThrow(
			expect.objectContaining({ code: 'invalid', field: 'extra', message: 'Unknown filter: extra, more.' })
		);
	});

	it.each([[null], ['x'], [5], [[]]])('demands an object, not %j', (value) => {
		expect(() => parseInput(schema, value)).toThrow(
			expect.objectContaining({ code: 'invalid', message: 'The search must be given as an object.' })
		);
	});
});
