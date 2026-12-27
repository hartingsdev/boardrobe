import { building, dev } from '$app/env';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { isConfirmed, startAccountChecks } from '#lib/server/auth/confirm.js';
import { cleanUpLinks } from '#lib/server/auth/links.js';
import { accountForSession, sessionCookieName } from '#lib/server/auth/session.js';
import { startBackups } from '#lib/server/backup-schedule.js';
import { bodyLimitProblem, limitBody } from '#lib/server/body-limit.js';
import { chosenLanguage } from '#lib/server/domain/account.js';
import { cleanUpImages } from '#lib/server/images.js';
import { languageOf, say, setLanguage, translateErrorPage } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import { APP_VERSION } from '#lib/server/version.js';
import { problem as about } from '#lib/texts/problem.js';

/**
 * The route that serves and accepts pictures (src/routes/(app)/games/[id]/image). It is the only one that
 * may accept a large body and let its pictures be cached for a long time.
 */
const IMAGE_ROUTE = '/(app)/games/[id]/image';

/**
 * Everything behind a link to a shelf (src/routes/s): the only pages with data of an account that need no session. By
 * route, because `/%73/…` leads there as well, and by path, because an address that cannot even be read has no route.
 */
const isShared = ({ route, url }: Pick<RequestEvent, 'route' | 'url'>) =>
	(route.id?.startsWith('/s/') ?? false) || /^\/s(?:\/|$)/.test(url.pathname);

/**
 * Runs once when the server starts. Configuration and database (with its migrations) are opened here,
 * not on the first request: if something is wrong, the server does not start. The process exits with an
 * error code, and the message names the faulty variables (never values). During the build there is
 * neither a configuration nor a database. The development server does not exit: SvelteKit replaces
 * `handle` with a function that throws the error. Every request, including `/healthz` and the sign-in,
 * then answers with 500, and the console gives the reason each time. The `handle` below does not run at
 * all in that case.
 *
 * After that expired links are deleted, the daily backup begins, and orphaned pictures are removed. The
 * development server does none of this: it reloads this module on every change and would end up with several schedules.
 */
export const init: ServerInit = async () => {
	if (building) return;
	const runtime = getRuntime();
	if (dev) return;
	const database = runtime.db.pragma('user_version', { simple: true });
	console.log(`Boardrobe ${APP_VERSION}, database version ${database}`);
	cleanUpLinks(runtime.db);
	startBackups(runtime);
	cleanUpImages(runtime);
	startAccountChecks(runtime.db, runtime.config);
	// If the limit of the Node server is too low for pictures, nobody would notice until they upload one.
	const problem = bodyLimitProblem(process.env.BODY_SIZE_LIMIT);
	if (problem) console.error(problem);
};

/**
 * Loads the language and its texts into `event.locals` and the session into `event.locals.owner`, and protects all
 * pages under `(app)`. `/auth`, `/healthz`, `/api`, `/mcp` and `/.well-known` are outside `(app)` and control access to
 * themselves. So does `/s`, the pages behind a link to a shelf: there the session is not even looked at, so that
 * whoever is signed in sees what everybody with the link sees. tests/unit/hooks.test.ts lists all that is open.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.owner = null;
	// The production server does not start at all with a faulty configuration, and the development server
	// skips this function after an error in `init` (see there). Should `getRuntime()` fail to answer anyway,
	// nobody has a session: pages under (app) redirect to the sign-in, which reports the error, and /healthz
	// reports it itself (503), instead of this function crashing.
	const runtime = tryRuntime();
	const shared = isShared(event);
	const token = runtime && !shared && event.cookies.get(sessionCookieName(runtime.config));
	if (runtime && token) {
		const now = new Date();
		const signedIn = accountForSession(runtime.db, token, now);
		if (signedIn && (await isConfirmed(runtime.db, runtime.config, signedIn, now))) event.locals.owner = signedIn;
	}
	const { owner } = event.locals;
	// If reading the session or the choice fails, there is no language yet, and the error page is in English as a whole:
	// SvelteKit answers an error in this function with src/error.html, which nobody translates then.
	await setLanguage(event, languageOf(event, runtime && owner && chosenLanguage(runtime.db, owner)));
	// The Node server allows up to 11 MB for all routes (because of the pictures); everywhere else 512 KB apply.
	// SvelteKit offers no way to replace the request, its type is read-only. The event is an ordinary object, and form
	// actions and routes read the request from it only later. If an update changes that, tests/e2e/images.spec.ts
	// (“only the picture may send more than 512 KB”) fails: it sends such requests to the real server.
	if (event.route.id !== IMAGE_ROUTE) {
		const tooLarge = say(event.locals, about('requestTooLarge'));
		(event as { request: Request }).request = limitBody(event.request, undefined, tooLarge);
	}

	const { language } = event.locals;
	/** The language of the page as a whole, in src/app.html. */
	const transformPageChunk = ({ html }: { html: string }) => html.replace('<html lang="%lang%"', `<html lang="${language}"`);
	const isPrivate = event.route.id?.startsWith('/(app)') ?? false;
	// An address that cannot be decoded would get SvelteKit's own page. It is a broken link like any other.
	if (shared && event.route.id === null) return behindLink(await event.fetch('/s/-'));
	const response =
		isPrivate && event.locals.owner === null
			? signedOut(event)
			: await translateErrorPage(await resolve(event, { transformPageChunk }), event.locals);
	if (shared) return behindLink(response);
	// Pages and data of an account belong in no cache, not even the browser's. The browser may keep only a
	// picture (whose address contains its identifier), and only if the route itself has said so.
	const keep = event.route.id === IMAGE_ROUTE && response.ok && response.headers.has('cache-control');
	if (isPrivate && !keep) response.headers.set('cache-control', 'private, no-store');
	// The sign-in and unknown addresses: what they say depends on the browser, and on the account if there is one.
	if (event.route.id === null || event.route.id.startsWith('/auth/')) response.headers.append('vary', 'Accept-Language, Cookie');
	return response;
};

/**
 * An answer behind a link to a shelf. No cache keeps it, or it would still be there after the link is deleted; no search
 * engine lists it; and the address, which contains the secret, is not passed on to sites that the page links to.
 *
 * SvelteKit gives a few answers before `handle` runs, and they lack these headers: the redirect (308) for a slash after
 * the address of a picture, the refusal (403) of a form or a writing request from elsewhere, and a request it cannot
 * read (400). None of them looks at the link, and none contains its secret or anything of a shelf.
 */
function behindLink(response: Response): Response {
	const { headers } = response;
	headers.set('cache-control', 'private, no-store');
	headers.set('referrer-policy', 'no-referrer');
	headers.set('x-robots-tag', 'noindex, nofollow');
	headers.set('vary', 'Accept-Language');
	return response;
}

/** The answer to pages under `(app)` when nobody is signed in: off to the sign-in. */
function signedOut(event: RequestEvent): Response {
	// Only read requests can be repeated after the sign-in.
	const readOnly = event.request.method === 'GET' || event.request.method === 'HEAD';
	// Forms and uploads in the background could not follow the redirect to the provider. They get an answer
	// that the browser understands; from there it goes to the sign-in, draft included (submit.ts).
	const background =
		event.request.headers.get('x-sveltekit-action') === 'true' ||
		(!readOnly && (event.request.headers.get('accept') ?? '').includes('application/json'));
	if (background) {
		const error = { status: 401, message: say(event.locals, about('signInFirst')) };
		return Response.json({ type: 'error', status: 401, error }, { status: 401 });
	}
	const next = readOnly
		? `?next=${encodeURIComponent(event.url.pathname + event.url.search)}`
		: '';
	return new Response(null, { status: 303, headers: { location: `/auth/login${next}` } });
}

/**
 * Messages for the error pages. Our own errors (`error(404, '…')`) already bring theirs.
 * Unexpected errors are logged with route, name and place in the code, but without their message and
 * without the address, because those can contain names and notes.
 */
export const handleError: HandleServerError = (problem) => {
	if (problem.kind === 'app') return;
	if (problem.kind !== 'unknown') {
		return {
			message: say(problem.event.locals, about(problem.error.status === 404 ? 'pageMissing' : 'requestUnclear'))
		};
	}
	const { error, event } = problem;
	const name = error instanceof Error ? error.name : 'Unknown';
	const frames = (error instanceof Error ? (error.stack ?? '') : '')
		.split('\n')
		.filter((line) => /^\s+at /.test(line));
	console.error([`page ${event.request.method} ${event.route.id ?? '-'} 500 ${name}`, ...frames].join('\n'));
	return { message: say(event.locals, about('unexpected')) };
};

function tryRuntime() {
	try {
		return getRuntime();
	} catch {
		return null;
	}
}
