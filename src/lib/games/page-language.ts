// Runs in the browser: the texts of a page are fixed when it is loaded, but the server words its part (plays, errors) in
// the language of each request. The two differ once the language is changed on another device, or another account signs
// in in a second tab. Then the page has to be loaded anew.
import type { Language } from '#lib/texts/language.js';

/** Of this tab, and only ever set in the browser: on the server a module is shared by all requests. */
let shown: Language | undefined;
let latest: Language | undefined;

/** The language in which this page was loaded. */
export function pageLoadedIn(language: Language): void {
	shown = latest = language;
}

/** The language of the newest answer of the server, also of one that is loaded ahead. */
export function serverAnsweredIn(language: Language): void {
	latest = language;
}

/** Whether the page speaks another language than the server does by now. */
export const isOutdated = (): boolean => shown !== undefined && latest !== shown;
