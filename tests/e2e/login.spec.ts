import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { expect, test, type Page } from '../support/test';

const provider = 'http://127.0.0.1:4174';
const app = 'http://127.0.0.1:4173';

/** Auf der Seite des Testdienstes die Anmeldung als `user` abschließen. */
async function signIn(page: Page, user: string) {
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: user }).click();
}

/** Meldet ab, wie es ein Knopf der App tun wird: ein POST-Formular, abgeschickt von der eigenen Seite. */
async function logOut(page: Page) {
	await page.evaluate(() => {
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/auth/logout';
		document.body.append(form);
		form.submit();
	});
}

async function sessionCookie(page: Page) {
	const cookies = await page.context().cookies(app);
	return cookies.find((cookie) => cookie.name === 'bs_session');
}

test('/spiele leitet zur Anmeldung und danach zurück nach /spiele', async ({ page }) => {
	await page.goto('/spiele');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/spiele');
	await expect(page.getByRole('heading', { name: 'Spiele' })).toBeVisible();
});

test('nach dem Abmelden leitet /spiele wieder zur Anmeldung', async ({ page }) => {
	await page.goto('/spiele');
	await signIn(page, 'anna');
	await expect(page.getByRole('heading', { name: 'Spiele' })).toBeVisible();

	await logOut(page);
	// Abmelden führt zur Anmeldung, auch wenn der Anbieter sich noch an die Person erinnert.
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	expect(await sessionCookie(page)).toBeUndefined();

	await page.goto('/spiele');
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await signIn(page, 'ben');
	await expect(page).toHaveURL('/spiele');
});

for (const next of ['https://evil.example', '//evil.example', '/\\evil.example']) {
	test(`/auth/login?next=${next} führt nach der Anmeldung zu /spiele`, async ({ page }) => {
		await page.goto(`/auth/login?next=${encodeURIComponent(next)}`);
		await signIn(page, 'anna');
		await expect(page).toHaveURL('/spiele');
	});
}

test('ein Pfad in next bleibt erhalten', async ({ page }) => {
	await page.goto(`/auth/login?next=${encodeURIComponent('/spiele?ansicht=regal')}`);
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/spiele?ansicht=regal');
});

test('Callback mit falschem state ergibt 400 und keine Sitzung', async ({ request }) => {
	const login = await request.get('/auth/login', { maxRedirects: 0 });
	expect(login.status()).toBe(303);
	expect(login.headers()['location']).toMatch(new RegExp(`^${provider}/`));

	const callback = await request.get('/auth/callback?code=irgendein-code&state=falsch', {
		maxRedirects: 0
	});
	expect(callback.status()).toBe(400);
	const cookies = callback.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
	expect(cookies.some((h) => h.value.startsWith('bs_session='))).toBe(false);

	const protectedPage = await request.get('/spiele', { maxRedirects: 0 });
	expect(protectedPage.status()).toBe(303);
	expect(protectedPage.headers()['location']).toBe('/auth/login?next=%2Fspiele');
});

test('Callback ohne vorherige Anmeldung ergibt 400', async ({ request }) => {
	const callback = await request.get('/auth/callback?code=x&state=y', { maxRedirects: 0 });
	expect(callback.status()).toBe(400);
});

for (const [name, order] of [['erste', [0, 1]], ['zweite', [1, 0]]] as const) {
	test(`zwei Tabs melden sich zugleich an, der ${name} zuerst: beide kommen an ihr Ziel`, async ({ page, context }) => {
		const tabs = [page, await context.newPage()];
		const targets = ['/spiele', '/tagebuch'];
		for (const [i, tab] of tabs.entries()) {
			await tab.goto(targets[i]);
			await expect(tab).toHaveURL(new RegExp(`^${provider}/interaction/`));
		}
		for (const i of order) {
			await signIn(tabs[i], 'anna');
			await expect(tabs[i]).toHaveURL(targets[i]);
		}
		const names = (await context.cookies(`${app}/auth/callback`)).map((cookie) => cookie.name);
		expect(names.filter((name) => name.startsWith('bs_login'))).toEqual([]);
	});
}

test('Abmelden geht nur per POST von der eigenen Seite aus', async ({ page }) => {
	await page.goto('/spiele');
	await signIn(page, 'anna');
	await expect(page.getByRole('heading', { name: 'Spiele' })).toBeVisible();

	const link = await page.request.get('/auth/logout', { maxRedirects: 0 });
	expect(link.status()).toBe(405);
	const foreign = await page.request.post('/auth/logout', {
		headers: { origin: 'https://evil.example' },
		form: { irgendwas: '1' },
		maxRedirects: 0
	});
	expect(foreign.status()).toBe(403);

	await page.goto('/spiele');
	await expect(page).toHaveURL('/spiele');
	await expect(page.getByRole('heading', { name: 'Spiele' })).toBeVisible();
});

test('jede Anmeldung bekommt ein neues Sitzungstoken, das alte ist danach ungültig', async ({
	page,
	request
}) => {
	await page.goto('/spiele');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/spiele');
	const first = (await sessionCookie(page))!.value;

	// Zweite Anmeldung, ohne vorher abzumelden: der Anbieter erinnert sich und fragt nicht nach.
	await page.goto('/auth/login');
	await expect(page).toHaveURL('/spiele');
	const second = (await sessionCookie(page))!.value;
	expect(second).not.toBe(first);

	const old = await request.get('/spiele', {
		headers: { cookie: `bs_session=${first}` },
		maxRedirects: 0
	});
	expect(old.status()).toBe(303);
	const current = await request.get('/spiele', {
		headers: { cookie: `bs_session=${second}` },
		maxRedirects: 0
	});
	expect(current.status()).toBe(200);
});

test('Sitzungscookie: HttpOnly, SameSite=Lax, 30 Tage, ohne Secure bei http', async ({ page }) => {
	await page.goto('/spiele');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/spiele');

	const cookie = (await sessionCookie(page))!;
	expect(cookie.httpOnly).toBe(true);
	expect(cookie.sameSite).toBe('Lax');
	expect(cookie.secure).toBe(false);
	expect(cookie.path).toBe('/');
	const days = (cookie.expires - Date.now() / 1000) / 86_400;
	expect(days).toBeGreaterThan(29.9);
	expect(days).toBeLessThanOrEqual(30);

	// Das Cookie mit dem Zwischenzustand ist nach der Anmeldung weg.
	const names = (await page.context().cookies(`${app}/auth/callback`)).map((c) => c.name);
	expect(names.filter((name) => name.startsWith('bs_login'))).toEqual([]);
});

test('die Datenbank kennt nur den Hash des Tokens und den konfigurierten Aussteller', async ({
	page
}) => {
	await page.goto('/spiele');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/spiele');
	const token = (await sessionCookie(page))!.value;

	const db = new Database('.e2e-data/data/app.db', { readonly: true });
	try {
		const hash = createHash('sha256').update(token).digest('hex');
		expect(db.prepare('SELECT count(*) AS n FROM sessions WHERE token_hash = ?').get(hash)).toEqual({
			n: 1
		});
		expect(db.prepare('SELECT count(*) AS n FROM sessions WHERE token_hash = ?').get(token)).toEqual({
			n: 0
		});
		const accounts = db.prepare('SELECT issuer, sub FROM accounts').all();
		expect(accounts).toContainEqual({ issuer: provider, sub: 'anna' });
	} finally {
		db.close();
	}
});

test('/ leitet nach /spiele', async ({ request }) => {
	const response = await request.get('/', { maxRedirects: 0 });
	expect([307, 308]).toContain(response.status());
	expect(response.headers()['location']).toBe('/spiele');
});

test('/healthz bleibt ohne Anmeldung erreichbar', async ({ request }) => {
	const response = await request.get('/healthz', { maxRedirects: 0 });
	expect(response.status()).toBe(200);
});
