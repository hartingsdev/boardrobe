import { error, redirect } from '@sveltejs/kit';
import { finishLogin, LOGIN_COOKIE, LoginError, RELOGIN_COOKIE } from '#lib/server/auth/oidc.js';
import {
	accountFor,
	createSession,
	deleteSession,
	sessionCookieName,
	sessionCookieOptions
} from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const { config, db } = getRuntime();

	// Der Zwischenzustand gilt für genau einen Versuch, egal wie er ausgeht.
	const attemptCookie = cookies.get(LOGIN_COOKIE);
	cookies.delete(LOGIN_COOKIE, { path: '/auth' });

	let identity;
	try {
		identity = await finishLogin(config, url, attemptCookie, new Date());
	} catch (problem) {
		console.error('Anmeldung fehlgeschlagen:', (problem as Error).message);
		if (problem instanceof LoginError) {
			error(
				400,
				'Die Anmeldung ist fehlgeschlagen oder abgelaufen. Bitte melde dich noch einmal an.'
			);
		}
		error(
			502,
			'Der Anmeldedienst ist gerade nicht erreichbar. Bitte versuche es später noch einmal.'
		);
	}

	const accountId = accountFor(db, identity.issuer, identity.sub);

	// Jede Anmeldung bekommt ein neues Token; eine bisherige Sitzung dieses Browsers endet.
	const cookieName = sessionCookieName(config);
	const previous = cookies.get(cookieName);
	if (previous) deleteSession(db, previous);
	const token = createSession(db, accountId, new Date());
	cookies.set(cookieName, token, sessionCookieOptions(config));
	cookies.delete(RELOGIN_COOKIE, { path: '/auth' });

	redirect(303, identity.next);
};
