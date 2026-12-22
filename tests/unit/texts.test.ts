import type { RequestEvent } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import english from '#lib/texts/en/index.js';
import { problems } from '#lib/texts/en/problems.js';
import type { Problems, Texts } from '#lib/texts/index.js';
import { createFormats } from '#lib/texts/formats.js';
import { englishText, problem, problemText } from '#lib/texts/problem.js';
import { SECOND, secondProblems, secondTexts } from '../support/second-language';

// There is only English so far. These tests add a second language (../support/second-language.ts) where the app
// chooses and loads one, and show that nothing else has to change for it.
vi.mock('#lib/server/runtime.js', () => ({
	getRuntime: () => {
		throw new Error('Nobody is signed in here.');
	}
}));
vi.mock('#lib/server/language.js', async (original) => ({
	...(await original<typeof import('#lib/server/language.js')>()),
	languageOf: (event: RequestEvent) => event.request.headers.get('accept-language') ?? 'en'
}));
const loaded = vi.hoisted(() => [] as string[]);
vi.mock('#lib/texts/index.js', () => ({
	loadTexts: async (language: string) => {
		loaded.push(language);
		return language === SECOND ? secondTexts : english;
	},
	loadProblems: async (language: string) => (language === SECOND ? secondProblems : problems)
}));

import { formAction, orNotFound } from '#lib/server/pages.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { handle, handleError } from '../../src/hooks.server';
import { load as layoutLoad } from '../../src/routes/+layout';
import { load as layoutServerLoad } from '../../src/routes/+layout.server';
import ArchiveInLayout from '../support/ArchiveInLayout.svelte';

afterEach(() => void loaded.splice(0));

const SHELL = '<!doctype html><html lang="%lang%"><body>%body%</body></html>';

/** A request from `handle` to the finished page; `wait` stops in the middle, where another request can come in. */
async function open(language: string, wait: () => Promise<void> = async () => {}): Promise<string> {
	const url = new URL('http://127.0.0.1:4173/more/archive');
	const event = {
		url,
		locals: {},
		route: { id: '/more/archive' },
		request: new Request(url, { headers: { 'accept-language': language } }),
		cookies: { get: () => undefined }
	} as unknown as RequestEvent;
	const response = await handle({
		event,
		resolve: async (event, options) => {
			await wait();
			// What SvelteKit does: the load functions of the layout, then the page, then `transformPageChunk`.
			const data = (await layoutServerLoad(event as never)) as { language: 'en' };
			const props = (await layoutLoad({ data } as never)) as { texts: Texts };
			await wait();
			const { body } = render(ArchiveInLayout, { props });
			let missing = '';
			try {
				orNotFound(event.locals, () => {
					throw new DomainError('not_found', problem('gameMissing'));
				});
			} catch (thrown) {
				missing = (thrown as { body: { message: string } }).body.message;
			}
			const html = SHELL.replace('%body%', `${body}<aside>${missing}</aside>`);
			return new Response(await options!.transformPageChunk!({ html, done: true }));
		}
	});
	return response.text();
}

/** What people see or hear of a page. */
const textsOf = (html: string) => [
	...[...html.matchAll(/ (?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map(([, text]) => text),
	...html
		// Tags, and the comments in which Svelte marks its blocks
		.split(/<[^>]*>/)
		.map((text) => text.trim())
		.filter(Boolean)
];

describe('a second language', () => {
	it('shows a page from the server in the language of the request, with matching lang', async () => {
		const first = await open('en');
		expect(first).toContain('<html lang="en">');
		expect(first).toContain(english.archive.emptyText);
		expect(first).toContain('This game doesn’t exist.');
		expect(first).not.toContain('⟦');

		const second = await open(SECOND);
		expect(second).toContain(`<html lang="${SECOND}">`);
		expect(second).toContain(`<aside>⟦This game doesn’t exist.⟧</aside>`);
		const texts = textsOf(second);
		expect(texts).toContain(secondTexts.archive.emptyText);
		// Building blocks from src/lib/ui/ as well.
		expect(texts).toContain(secondTexts.ui.backTo(secondTexts.common.area));
		expect(texts.filter((text) => !/^⟦.*⟧$/su.test(text))).toEqual([]);
	});

	it('loads only the texts of the language it shows', async () => {
		await open(SECOND);
		expect(new Set(loaded)).toEqual(new Set([SECOND]));
	});

	it('never mixes two requests at the same time', async () => {
		const alone = { en: await open('en'), [SECOND]: await open(SECOND) } as Record<string, string>;
		const languages = Array.from({ length: 12 }, (_, index) => (index % 2 ? SECOND : 'en'));
		// All of them reach each stop before any goes on.
		const barrier = (size: number) => {
			let waiting: (() => void)[] = [];
			return () =>
				new Promise<void>((go) => {
					waiting.push(go);
					if (waiting.length < size) return;
					const all = waiting;
					waiting = [];
					for (const next of all) next();
				});
		};
		const stop = barrier(languages.length);
		const pages = await Promise.all(languages.map((language) => open(language, stop)));
		pages.forEach((page, index) => expect(page).toBe(alone[languages[index]]));
	});

	it('answers an unexpected error in the language of the request', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const event = { request: new Request('http://127.0.0.1/'), route: { id: null }, locals: { problems: secondProblems } };
			const answer = (locals: object) => handleError({ kind: 'unknown', error: new Error('x'), event: { ...event, locals } } as never);
			expect(await answer(event.locals)).toEqual({ message: '⟦Try again in a few minutes.⟧' });
			// Failed before the language was known
			expect(await answer({})).toEqual({ message: 'Try again in a few minutes.' });
		} finally {
			log.mockRestore();
		}
	});
});

describe('errors', () => {
	it('keep code and values and have the English sentence as their message', () => {
		const error = new DomainError('invalid', problem('titleTooLong', 200), 'title');
		expect(error.message).toBe('The title is too long (at most 200 characters).');
		expect(error.problem).toEqual({ code: 'titleTooLong', values: 200 });
		expect(problemText(secondProblems, error.problem!)).toBe('⟦The title is too long (at most 200 characters).⟧');
	});

	it('words an error inside another one in the same language', () => {
		const inner = problem('inExpansion', { name: 'Cities', problem: problem('nameTooLong', 200) });
		expect(englishText(inner)).toBe('“Cities”: The name is too long (at most 200 characters).');
		expect(problemText(secondProblems, inner)).toBe('⟦“Cities”: ⟦The name is too long (at most 200 characters).⟧⟧');
	});

	it('a value may be a list', () => {
		expect(englishText(problem('unknownField', ['a', 'b']))).toBe('Unknown field: a, b.');
	});

	it('of a form action come back in the language of the request', () => {
		// Without a session the answer is an error of its own.
		const locals = { owner: null, problems: secondProblems } as unknown as App.Locals;
		return expect(formAction({ locals, request: new Request('http://127.0.0.1/') }, () => {})).rejects.toMatchObject({
			status: 401,
			body: { message: '⟦Please sign in.⟧' }
		});
	});
});

describe('the type check', () => {
	// These lines matter for `npm run check`: an unused `@ts-expect-error` is an error itself.
	it('refuses a language with a missing, an extra or a different entry', () => {
		const { missing: _, ...withoutOne } = english.suggest;
		// @ts-expect-error `missing` is not there
		const incomplete: Texts['suggest'] = withoutOne;
		// @ts-expect-error `extra` is not in English
		const more: Texts['count'] = { games: () => '', plays: () => '', extra: '' };
		// @ts-expect-error a function where English has a text
		const other: Texts['diary']['title'] = () => '';
		// @ts-expect-error wants something English does not give
		const wrong: Texts['count']['games'] = (name: string) => name;
		// @ts-expect-error the errors of the server count as well
		const errors: Problems = {};
		const right: Texts['count'] = { games: (count) => `${count}`, plays: () => '' };
		expect([incomplete, more, other, wrong, errors, right]).toHaveLength(6);
	});

	it('refuses an error without its values', () => {
		// @ts-expect-error the limit is missing
		const one = () => problem('titleTooLong');
		// @ts-expect-error there is no such error
		const two = () => problem('noSuchProblem');
		expect([one, two]).toHaveLength(2);
	});
});

describe('formats', () => {
	it('write dates, numbers and lists as the language does', () => {
		const other = createFormats('fr', ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.']);
		expect(other.rating(7.75)).toBe('7,8');
		expect(other.number(2.27)).toBe('2,27');
		expect(other.and(['a', 'b', 'c'])).toBe('a, b et c');
		expect(other.month('2026-12-01')).toBe('décembre 2026');
		expect(english.formats.rating(7)).toBe('7.0');
		expect(english.formats.number(3)).toBe('3');
	});
});
