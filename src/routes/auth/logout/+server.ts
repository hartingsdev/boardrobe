import { RELOGIN_COOKIE } from '#lib/server/auth/oidc.js';
import {
	deleteSession,
	SESSION_LIFETIME_MS,
	sessionCookieName
} from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

// POST only: a link on another site cannot sign anyone out. SvelteKit also rejects forms from other
// addresses.
export const POST: RequestHandler = ({ cookies }) => {
	const { config, db } = getRuntime();

	const secure = config.origin.protocol === 'https:';
	const cookieName = sessionCookieName(config);
	const token = cookies.get(cookieName);
	if (token) deleteSession(db, token);
	cookies.delete(cookieName, { path: '/', secure });

	// The provider still knows the person. The next sign-in should ask again all the same.
	cookies.set(RELOGIN_COOKIE, '1', {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		maxAge: SESSION_LIFETIME_MS / 1000
	});
	// The browser may keep people’s own pictures for a very long time (Cache-Control: immutable). Someone who signs
	// out on a shared device should not leave them behind: on signing out, the browser empties its cache for
	// this address.
	return new Response(null, { status: 303, headers: { location: '/', 'clear-site-data': '"cache"' } });
};
