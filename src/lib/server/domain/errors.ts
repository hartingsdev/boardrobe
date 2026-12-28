import { z } from 'zod';
// Relative, because the browser tests load the domain without Vite, where no `#lib` is resolved.
import { problemOf } from '../../shared/schemas.js';
import { englishText, type Problem } from '../../texts/problem.js';

export type DomainErrorCode = 'not_found' | 'invalid' | 'conflict';

/**
 * Error of the domain logic. The message is the English sentence for REST, MCP and the log; it speaks to “you”. The
 * interface shows `problem` in the language of the request instead. `field` names the affected field, if there is one
 * (its name in the code).
 */
export class DomainError extends Error {
	readonly code: DomainErrorCode;
	readonly field?: string;
	/** Missing only for what nobody can cause in the interface, only in REST and MCP: that has just an English message. */
	readonly problem?: Problem;
	/** What else was found in the same attempt, for the forms. REST and MCP report only this one. */
	others: readonly DomainError[] = [];

	constructor(code: DomainErrorCode, problem: Problem | string, field?: string) {
		super(typeof problem === 'string' ? problem : englishText(problem));
		this.name = 'DomainError';
		this.code = code;
		if (typeof problem !== 'string') this.problem = problem;
		if (field !== undefined) this.field = field;
	}
}

/** Runs all checks and throws the first error; it carries those of the others. */
export function checkAll(...checks: (() => void)[]): void {
	const found: DomainError[] = [];
	for (const check of checks) {
		try {
			check();
		} catch (error) {
			if (!(error instanceof DomainError)) throw error;
			found.push(error, ...error.others);
		}
	}
	if (found.length === 0) return;
	const [first, ...others] = found;
	first.others = others;
	throw first;
}

/** What can still be checked when a part of the input is wrong. */
export interface Rules<T> {
	/** The schema with all fields optional, to read what is right. */
	partial: z.ZodType<Partial<T>>;
	/** `wrong` names the fields that could not be read. */
	check: (valid: Partial<T>, wrong: ReadonlySet<string>) => void;
}

/**
 * Checks `value` against the schema and returns the (trimmed) result. A mismatch becomes an `invalid` error with the
 * problem of the schema (its message if it has none); `field` is the topmost field in the path, for unknown fields the
 * first unknown one, otherwise `rootField`. The first error of every further field and whatever `rules` finds in the
 * rest come with it (`others`).
 */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown, rootField?: string, rules?: Rules<NoInfer<T>>): T {
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	const fields = new Set<string | undefined>();
	const errors: DomainError[] = [];
	for (const issue of result.error.issues) {
		const first = issue.code === 'unrecognized_keys' ? issue.keys[0] : issue.path[0];
		const field = first === undefined ? rootField : String(first);
		if (fields.has(field)) continue;
		fields.add(field);
		errors.push(new DomainError('invalid', problemOf(issue) ?? issue.message, field));
	}
	const [error, ...others] = errors;
	error.others = others;
	checkAll(
		() => {
			throw error;
		},
		() => {
			if (!rules || typeof value !== 'object' || value === null) return;
			const wrong = new Set([...fields].filter((field) => field !== undefined));
			const rest = Object.entries(value).filter(([key]) => !wrong.has(key));
			const valid = rules.partial.safeParse(Object.fromEntries(rest));
			if (valid.success) rules.check(valid.data, wrong);
		}
	);
	// Not reached: the first check always throws.
	throw error;
}

/**
 * A strict object schema with readable messages: unknown fields are named, and anything that is not an
 * object gives “The details must be given as an object.”. Only REST and MCP send such objects, so this stays English.
 */
export function strict<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown field: ${issue.keys.join(', ')}.`
				: 'The details must be given as an object.'
	});
}

/**
 * Like `strict`, for the filters of a search: unknown filters are named, and anything that is not an
 * object gives “The search must be given as an object.”. Shared by games and plays; English for the same reason.
 */
export function strictFilters<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown filter: ${issue.keys.join(', ')}.`
				: 'The search must be given as an object.'
	});
}
