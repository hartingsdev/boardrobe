// Loads the catalogues. Each language is a chunk of its own, so that a page loads only the one it shows.
import type { Language } from './language.js';
import type { Problems, Texts } from './types.js';

export type { Texts, Problems } from './types.js';
export type { Language } from './language.js';

const CATALOGUES: Record<Language, () => Promise<{ default: Texts }>> = {
	en: () => import('./en/index.js'),
	de: () => import('./de/index.js')
};

/** The texts of a language for pages and components. */
export const loadTexts = async (language: Language): Promise<Texts> => (await CATALOGUES[language]()).default;

const PROBLEMS: Record<Language, () => Promise<{ problems: Problems }>> = {
	en: () => import('./en/problems.js'),
	de: () => import('./de/problems.js')
};

/** The errors in a language. Only the server words them, so they never go to the browser. */
export const loadProblems = async (language: Language): Promise<Problems> => (await PROBLEMS[language]()).problems;
