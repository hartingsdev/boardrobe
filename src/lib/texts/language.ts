/** The languages of the interface. Adding one here makes the type check ask for its catalogue (index.ts). */
export const LANGUAGES = ['en'] as const;
export type Language = (typeof LANGUAGES)[number];

/** For whoever has not chosen anything, and for errors before the language of a request is known. */
export const DEFAULT_LANGUAGE: Language = 'en';
