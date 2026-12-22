import { getContext, setContext } from 'svelte';
import type { Texts } from './types.js';

const KEY = Symbol('texts');

/**
 * Makes the texts available to every component below. Only the root layout does this. They stay the same as long as the
 * page does: choosing another language loads the page anew, which also gives it the right `lang`.
 */
export const setTexts = (texts: Texts): Texts => setContext(KEY, texts);

/** The texts of the current language, called while a component is set up: `const t = useTexts();`. */
export function useTexts(): Texts {
	const texts = getContext<Texts | undefined>(KEY);
	if (!texts) throw new Error('No texts: the component is not below the root layout.');
	return texts;
}
