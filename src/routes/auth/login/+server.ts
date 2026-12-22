import { error, redirect } from '@sveltejs/kit';
import {
	LOGIN_ATTEMPT_LIFETIME_S,
	RELOGIN_COOKIE,
	safeNext,
	startLogin,
	surplusLoginCookies
} from '#lib/server/auth/oidc.js';
import { say } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import { problem as about } from '#lib/texts/problem.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const { config } = getRuntime();
	const next = safeNext(url.searchParams.get('next'));
	// After signing out, the provider should ask the person to log in again instead of quietly letting them back in.
	const forceLogin = cookies.get(RELOGIN_COOKIE) !== undefined;

	let attempt;
	try {
		attempt = await startLogin(config, next, { forceLogin }, new Date());
	} catch (problem) {
		console.error('Sign-in not possible:', (problem as Error).message);
		error(502, say(locals, about('signInUnavailable')));
	}

	const added = { name: attempt.cookieName, value: attempt.cookie };
	for (const name of surplusLoginCookies(config, cookies.getAll(), added, new Date())) {
		cookies.delete(name, { path: '/auth' });
	}
	cookies.set(added.name, added.value, {
		// Needed only for the return under /auth/callback.
		path: '/auth',
		httpOnly: true,
		// Lax: the provider redirects back with an ordinary page view, and the cookie has to come along.
		sameSite: 'lax',
		secure: config.origin.protocol === 'https:',
		maxAge: LOGIN_ATTEMPT_LIFETIME_S
	});
	// The target comes from the provider's discovery document, not from the request.
	redirect(303, attempt.url, { external: true });
};
