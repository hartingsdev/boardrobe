// A second language for tests: English with brackets around every text. It is made from the real catalogue, so it never
// lacks an entry, and any word without brackets on a page did not come from the catalogue.
import english from '#lib/texts/en/index.js';
import { problems } from '#lib/texts/en/problems.js';
import type { Problems, Texts } from '#lib/texts/index.js';

/** Stands in for `Language`, which knows only the real ones. */
export const SECOND = 'xx';

function marked<T>(value: T): T {
	if (typeof value === 'string') return `⟦${value}⟧` as T;
	if (typeof value === 'function') return ((...given: unknown[]) => marked((value as unknown as (...given: unknown[]) => unknown)(...given))) as T;
	if (Array.isArray(value)) return value.map(marked) as T;
	if (typeof value === 'object' && value !== null) {
		return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, marked(entry)])) as T;
	}
	return value;
}

export const secondTexts: Texts = marked<Texts>(english);
export const secondProblems: Problems = marked<Problems>(problems);
