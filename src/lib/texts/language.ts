/** The languages of the interface. Adding one here makes the type check ask for its catalogue (index.ts). */
export const LANGUAGES = ['en', 'de'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Each in its own language, so that people find theirs on a page they cannot read. */
export const LANGUAGE_NAMES: Record<Language, string> = { de: 'Deutsch', en: 'English' };

/** For everybody whose browser asks for none of the languages, and for errors before the language of a request is known. */
export const DEFAULT_LANGUAGE: Language = 'en';

export const isLanguage = (value: unknown): value is Language => LANGUAGES.some((language) => language === value);

/**
 * The first language of the interface in an `Accept-Language` header: “de-AT,de;q=0.9,en;q=0.8” gives German. Whoever
 * prefers a language the interface does not have gets the next one on their list, and English at the end.
 */
export function languageFor(header: string | null): Language {
	const wanted = (header ?? '')
		.split(',')
		.map((entry) => {
			const [tag, ...parameters] = entry.split(';').map((part) => part.trim().toLowerCase());
			const quality = parameters.find((parameter) => parameter.startsWith('q='));
			return { language: tag.split('-')[0], quality: quality ? Number(quality.slice(2)) : 1 };
		})
		// A quality of 0 means “not this one”.
		.filter(({ quality }) => quality > 0)
		// Stable: with the same quality the order in the header counts.
		.sort((a, b) => b.quality - a.quality);
	return wanted.map(({ language }) => language).find(isLanguage) ?? DEFAULT_LANGUAGE;
}
