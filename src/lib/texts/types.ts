import type english from './en/index.js';
import type { problems } from './en/problems.js';

/** The shape of a catalogue without its words: any text and any function with the same values that returns one. */
export type Shape<T> = T extends string
	? string
	: T extends (...values: infer Values) => string
		? (...values: Values) => string
		: T extends (...values: never[]) => unknown
			? T
			: T extends readonly string[]
				? Words<T>
				: T extends object
					? { [Key in keyof T]: Shape<T[Key]> }
					: T;
/** A list keeps its length, so that a language cannot leave one out. */
type Words<T extends readonly string[]> = { readonly [Index in keyof T]: string };

/**
 * All texts of the interface in one language. English is the reference: a catalogue declared as `Texts` (or an area of it
 * as `Texts['games']`) fails the type check if an entry is missing, is called differently or is not in English.
 */
export type Texts = Shape<typeof english>;
/** What only the server says: errors of the domain logic, of the input schemas and of pages. */
export type Problems = Shape<typeof problems>;
