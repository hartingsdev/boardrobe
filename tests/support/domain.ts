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
