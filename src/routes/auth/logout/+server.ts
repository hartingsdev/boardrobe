import { RELOGIN_COOKIE } from '#lib/server/auth/oidc.js';
import {
	deleteSession,
	SESSION_LIFETIME_MS,
	sessionCookieName
} from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

// Nur POST: ein Link auf einer fremden Seite kann niemanden abmelden. SvelteKit lehnt zudem
// Formulare von anderen Adressen ab.
export const POST: RequestHandler = ({ cookies }) => {
	const { config, db } = getRuntime();

	const secure = config.origin.protocol === 'https:';
	const cookieName = sessionCookieName(config);
	const token = cookies.get(cookieName);
	if (token) deleteSession(db, token);
	cookies.delete(cookieName, { path: '/', secure });

	// Der Anbieter kennt die Person noch. Die nächste Anmeldung soll trotzdem erneut fragen.
	cookies.set(RELOGIN_COOKIE, '1', {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		maxAge: SESSION_LIFETIME_MS / 1000
	});
	// Eigene Bilder darf der Browser sehr lange behalten (Cache-Control: immutable). Wer sich auf einem
	// geteilten Gerät abmeldet, soll sie nicht zurücklassen: Der Browser leert beim Abmelden seinen
	// Zwischenspeicher für diese Adresse.
	return new Response(null, { status: 303, headers: { location: '/', 'clear-site-data': '"cache"' } });
};
