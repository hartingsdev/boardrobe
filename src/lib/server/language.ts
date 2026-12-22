// The language of a request. It belongs to the request (`event.locals`) and never to a module: the server answers
// several requests at the same time, and they can be in different languages.
import type { RequestEvent } from '@sveltejs/kit';
import { loadProblems, loadTexts } from '#lib/texts/index.js';
import { DEFAULT_LANGUAGE, type Language } from '#lib/texts/language.js';
import { englishText, problemText, type Problem } from '#lib/texts/problem.js';
import { DomainError } from '#lib/server/domain/errors.js';

/** Which language to answer in. */
export const languageOf = (_event: RequestEvent): Language => DEFAULT_LANGUAGE;

/** Puts language and texts into `event.locals`. `handle` calls it before anything else. */
export async function setLanguage(event: RequestEvent, language: Language): Promise<void> {
	const [texts, problems] = await Promise.all([loadTexts(language), loadProblems(language)]);
	Object.assign(event.locals, { language, texts, problems });
}

/**
 * The sentence for a problem in the language of the request; in English if the request failed before its language was
 * known, or for an error that only has an English message.
 */
export function say(locals: Partial<App.Locals>, one: Problem | DomainError): string {
	const problem = one instanceof DomainError ? one.problem : one;
	if (!problem) return (one as DomainError).message;
	return locals.problems ? problemText(locals.problems, problem) : englishText(problem);
}
