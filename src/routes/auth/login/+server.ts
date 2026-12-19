import { error, redirect } from '@sveltejs/kit';
import {
	LOGIN_ATTEMPT_LIFETIME_S,
	RELOGIN_COOKIE,
	safeNext,
	startLogin,
	surplusLoginCookies
} from '#lib/server/auth/oidc.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const { config } = getRuntime();
	const next = safeNext(url.searchParams.get('next'));
	// Nach dem Abmelden soll der Anbieter die Person neu anmelden, statt sie still wieder einzulassen.
	const forceLogin = cookies.get(RELOGIN_COOKIE) !== undefined;

	let attempt;
	try {
		attempt = await startLogin(config, next, { forceLogin }, new Date());
	} catch (problem) {
		console.error('Anmeldung nicht möglich:', (problem as Error).message);
		error(
			502,
			'Der Anmeldedienst ist gerade nicht erreichbar. Bitte versuche es später noch einmal.'
		);
	}

	const added = { name: attempt.cookieName, value: attempt.cookie };
	for (const name of surplusLoginCookies(config, cookies.getAll(), added, new Date())) {
		cookies.delete(name, { path: '/auth' });
	}
	cookies.set(added.name, added.value, {
		// Nur für die Rückkehr unter /auth/callback nötig.
		path: '/auth',
		httpOnly: true,
		// Lax: der Anbieter leitet mit einem normalen Seitenaufruf zurück, das Cookie muss mitkommen.
		sameSite: 'lax',
		secure: config.origin.protocol === 'https:',
		maxAge: LOGIN_ATTEMPT_LIFETIME_S
	});
	// Das Ziel stammt aus dem Discovery-Dokument des Anbieters, nicht aus der Anfrage.
	redirect(303, attempt.url, { external: true });
};
