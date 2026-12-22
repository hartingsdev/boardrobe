import { getContext, setContext } from 'svelte';

/** What the building blocks say themselves. Whoever uses them provides it, in the language of the page. */
export interface UiTexts {
	skipToContent: string;
	/** Name of the navigation. */
	sections: string;
	back: string;
	backTo: (page: string) => string;
	cancel: string;
	close: string;
	dismissMessage: string;
	copied: string;
	copyFailed: string;
	/** `TokenField`: offers to add what is not among the options. */
	create: (entry: string) => string;
	added: (entries: string[]) => string;
	alreadyChosen: string;
	removed: (entry: string) => string;
	remove: (chip: { entry: string; note?: string }) => string;
	suggestions: (field: string) => string;
}

const KEY = Symbol('ui texts');

/** Called once in the component around everything. */
export const setUiTexts = (texts: UiTexts): UiTexts => setContext(KEY, texts);

export function useUiTexts(): UiTexts {
	const texts = getContext<UiTexts | undefined>(KEY);
	if (!texts) throw new Error('No texts: call `setUiTexts` in a component around this one.');
	return texts;
}
