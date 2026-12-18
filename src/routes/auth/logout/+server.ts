import { redirect } from '@sveltejs/kit';
import { RELOGIN_COOKIE } from '#lib/server/auth/oidc.js';
import { deleteSession, SESSION_COOKIE, SESSION_LIFETIME_MS } from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

// Nur POST: ein Link auf einer fremden Seite kann niemanden abmelden. SvelteKit lehnt zudem
// Formulare von anderen Adressen ab.
export const POST: RequestHandler = ({ cookies }) => {
	const { config, db } = getRuntime();

	const token = cookies.get(SESSION_COOKIE);
	if (token) deleteSession(db, token);
	cookies.delete(SESSION_COOKIE, { path: '/' });

	// Der Anbieter kennt die Person noch. Die nächste Anmeldung soll trotzdem erneut fragen.
	cookies.set(RELOGIN_COOKIE, '1', {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		secure: config.origin.protocol === 'https:',
		maxAge: SESSION_LIFETIME_MS / 1000
	});
	redirect(303, '/');
};
