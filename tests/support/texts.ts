// The English texts for tests that call code directly, without `handle` in front.
import english from '#lib/texts/en/index.js';
import { problems } from '#lib/texts/en/problems.js';
import type { Problems, Texts } from '#lib/texts/index.js';

export const texts: Texts = english;

/** What `handle` puts into `event.locals` for the language. */
export const inEnglish: { language: 'en'; texts: Texts; problems: Problems } = { language: 'en', texts, problems };
