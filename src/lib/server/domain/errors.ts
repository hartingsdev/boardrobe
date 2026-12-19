import { z } from 'zod';

export type DomainErrorCode = 'not_found' | 'invalid' | 'conflict';

/**
 * Fehler der Fachlogik. Die Meldung ist deutsch, spricht mit „du“ und ist zum Anzeigen gedacht;
 * `field` nennt, falls vorhanden, die betroffene Angabe (Name im Code, englisch).
 */
export class DomainError extends Error {
	readonly code: DomainErrorCode;
	readonly field?: string;

	constructor(code: DomainErrorCode, message: string, field?: string) {
		super(message);
		this.name = 'DomainError';
		this.code = code;
		if (field !== undefined) this.field = field;
	}
}

/**
 * Prüft `value` gegen das Schema und liefert das (gekürzte) Ergebnis. Der erste Fehler wird zum
 * `invalid`-Fehler mit der Meldung des Schemas; `field` ist die oberste Angabe im Pfad,
 * bei unbekannten Feldern das erste unbekannte, sonst `rootField`.
 */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown, rootField?: string): T {
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	const issue = result.error.issues[0];
	const first = issue.code === 'unrecognized_keys' ? issue.keys[0] : issue.path[0];
	throw new DomainError('invalid', issue.message, first === undefined ? rootField : String(first));
}

/**
 * Ein strenges Objektschema mit deutschen Meldungen: unbekannte Angaben werden benannt, alles, was
 * kein Objekt ist, ergibt „Die Angaben müssen als Objekt angegeben werden.“.
 */
export function strict<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unbekannte Angabe: ${issue.keys.join(', ')}.`
				: 'Die Angaben müssen als Objekt angegeben werden.'
	});
}

/**
 * Wie `strict`, für die Filter einer Suche: unbekannte Filter werden benannt, alles, was kein Objekt
 * ist, ergibt „Die Suche muss als Objekt angegeben werden.“. Gemeinsam für Spiele und Partien.
 */
export function strictFilters<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unbekannter Filter: ${issue.keys.join(', ')}.`
				: 'Die Suche muss als Objekt angegeben werden.'
	});
}
