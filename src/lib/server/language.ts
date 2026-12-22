// The language of a request. It belongs to the request (`event.locals`) and never to a module: the server answers
// several requests at the same time, and they can be in different languages.
import type { RequestEvent } from '@sveltejs/kit';
import { loadProblems, loadTexts } from '#lib/texts/index.js';
import { DEFAULT_LANGUAGE, languageFor, type Language } from '#lib/texts/language.js';
import { englishText, problemText, type Problem } from '#lib/texts/problem.js';
import { DomainError } from '#lib/server/domain/errors.js';

/** REST and MCP: programs read these answers, so they are in English whatever anybody has chosen. */
const forPrograms = (event: RequestEvent) => /^\/(?:api|mcp)(?:\/|$)/.test(event.url.pathname);

/** Which language to answer in: the one somebody has chosen, otherwise the one their browser asks for. */
export const languageOf = (event: RequestEvent, chosen: Language | null = null): Language =>
	forPrograms(event) ? DEFAULT_LANGUAGE : (chosen ?? languageFor(event.request.headers.get('accept-language')));

/** Puts language and texts into `event.locals`. */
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

/**
 * src/error.html in the language of the request. SvelteKit answers with this fixed page when an error happens outside
 * the pages, above all while signing in. It has no texts of its own language there, only the message is worded. So the
 * few English words around it are replaced here; the file itself stays complete, because it is also what is left when
 * nothing else works.
 */
export async function translateErrorPage(response: Response, { language, texts }: App.Locals): Promise<Response> {
	const isPage = response.headers.get('content-type')?.startsWith('text/html') ?? false;
	if (language === DEFAULT_LANGUAGE || response.status < 400 || !isPage) return response;
	let html = await response.text();
	if (html.includes('<html lang="en" data-fixed>')) {
		const { common: english } = await loadTexts(DEFAULT_LANGUAGE);
		const { common } = texts;
		const status = String(response.status);
		const words = [
			['<html lang="en"', `<html lang="${language}"`],
			[`>${english.errorNumber(status)} –`, `>${common.errorNumber(status)} –`],
			[`>${english.errorTitle}<`, `>${common.errorTitle}<`],
			[`>${english.tryAgain}<`, `>${common.tryAgain}<`]
		];
		for (const [from, to] of words) html = html.replace(from, () => to);
	}
	const headers = new Headers(response.headers);
	headers.delete('content-length');
	return new Response(html, { status: response.status, statusText: response.statusText, headers });
}
