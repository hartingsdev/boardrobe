// Pure logic of `TokenField`, also runs in the browser.

/** Longer than any entry. The server also compares what a form sent before anything has checked it. */
const LONGEST = 1000;

/**
 * Comparison key: whitespace collapsed and trimmed, upper and lower case make no difference. Limits the length before
 * normalising; text beyond it is compared with its characters as they are.
 */
export const key = (text: string) =>
	(text.length > LONGEST ? text : text.normalize('NFKC')).replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en');

export const sameText = (a: string, b: string): boolean => key(a) === key(b);

export interface Suggestions {
	/** Options that contain the text and are not chosen yet; those that begin with it first. */
	matches: string[];
	/** The text as a new entry, if neither an option nor a chosen entry is called that. */
	create: string | null;
}

export function suggest(options: string[], chosen: string[], text: string): Suggestions {
	const wanted = key(text);
	const taken = new Set(chosen.map(key));
	const free = options.filter((option) => !taken.has(key(option)) && key(option).includes(wanted));
	// `sort` is stable: otherwise the order of the options stays.
	const rank = (option: string) => (key(option) === wanted ? 0 : key(option).startsWith(wanted) ? 1 : 2);
	return {
		matches: free.sort((a, b) => rank(a) - rank(b)),
		create:
			wanted === '' || taken.has(wanted) || options.some((option) => key(option) === wanted)
				? null
				: text.replace(/\s+/gu, ' ').trim()
	};
}

/** Takes entries into the selection, each once and in the spelling of the options. */
export function adopt(options: string[], chosen: string[], added: string[]): string[] {
	const result = [...chosen];
	for (const entry of added) {
		const text = entry.replace(/\s+/gu, ' ').trim();
		if (text && !result.some((other) => sameText(other, text))) {
			result.push(options.find((option) => sameText(option, text)) ?? text);
		}
	}
	return result;
}
