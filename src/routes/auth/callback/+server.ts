import { error, redirect } from '@sveltejs/kit';
import { rememberSignIn } from '#lib/server/auth/confirm.js';
import { finishLogin, loginCookieName, LoginError, RELOGIN_COOKIE } from '#lib/server/auth/oidc.js';
import {
	accountFor,
	createSession,
	deleteSession,
	sessionCookieName,
	sessionCookieOptions
} from '#lib/server/auth/session.js';
import { say } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import { languageFor } from '#lib/texts/language.js';
import { problem as about } from '#lib/texts/problem.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals, request }) => {
	const { config, db } = getRuntime();

	// The login state is valid for exactly one attempt, however it turns out.
	// Other sign-ins still in progress in this browser keep theirs.
	const attemptName = loginCookieName(url.searchParams.get('state'));
	const attemptCookie = attemptName === null ? undefined : cookies.get(attemptName);
	if (attemptName !== null && attemptCookie !== undefined) cookies.delete(attemptName, { path: '/auth' });

	let identity;
	try {
		identity = await finishLogin(config, url, attemptCookie, new Date());
	} catch (problem) {
		console.error('Sign-in failed:', (problem as Error).message);
		if (problem instanceof LoginError) {
			error(400, say(locals, about('signInFailed')));
		}
		error(502, say(locals, about('signInUnavailable')));
	}

	// Not the language of the request: that can be the one of another account still signed in in this browser.
	const language = languageFor(request.headers.get('accept-language'));
	const owner = accountFor(db, identity.issuer, identity.sub, language);

	rememberSignIn(db, config, owner, identity.refreshToken, new Date());

	// Every sign-in gets a new token; an earlier session of this browser ends.
	const cookieName = sessionCookieName(config);
	const previous = cookies.get(cookieName);
	if (previous) deleteSession(db, previous);
	const token = createSession(db, owner, new Date());
	cookies.set(cookieName, token, sessionCookieOptions(config));
	cookies.delete(RELOGIN_COOKIE, { path: '/auth' });

	redirect(303, identity.next);
};
