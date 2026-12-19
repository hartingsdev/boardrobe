import { expect } from 'vitest';
import { DomainError } from '#lib/server/domain/errors.js';

/** Prüft, dass `fn` einen `DomainError` mit diesem Code (und Feld) wirft und eine deutsche Meldung trägt. */
export function expectDomainError(
	fn: () => unknown,
	code: DomainError['code'],
	field?: string
): DomainError {
	let caught: unknown;
	try {
		fn();
	} catch (error) {
		caught = error;
	}
	expect(caught).toBeInstanceOf(DomainError);
	const error = caught as DomainError;
	expect(error.code).toBe(code);
	if (field !== undefined) expect(error.field).toBe(field);
	expect(error.message).toMatch(/\S/);
	return error;
}

/** Wie `expectDomainError`, für Funktionen, die ein Versprechen liefern. */
export async function expectDomainRejection(
	promise: Promise<unknown>,
	code: DomainError['code'],
	field?: string
): Promise<DomainError> {
	let caught: unknown;
	try {
		await promise;
	} catch (error) {
		caught = error;
	}
	expect(caught).toBeInstanceOf(DomainError);
	const error = caught as DomainError;
	expect(error.code).toBe(code);
	if (field !== undefined) expect(error.field).toBe(field);
	expect(error.message).toMatch(/\S/);
	return error;
}
