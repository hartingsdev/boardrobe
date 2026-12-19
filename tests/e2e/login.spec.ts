import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { expect, test, type Page } from '../support/test';

const provider = 'http://127.0.0.1:4174';
const app = 'http://127.0.0.1:4173';

/** Completes the sign-in as `user` on the page of the test service. */
async function signIn(page: Page, user: string) {
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: user }).click();
}

/** Signs out the way a button of the app will: a POST form, submitted from the app's own page. */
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
	return cookies.find((cookie) => cookie.name === 'brb_session');
}

test('/games redirects to the sign-in and then back to /games', async ({ page }) => {
	await page.goto('/games');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/games');
	await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
});

test('after signing out, /games redirects to the sign-in again', async ({ page }) => {
	await page.goto('/games');
	await signIn(page, 'anna');
	await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();

	await logOut(page);
	// Signing out leads to the sign-in, even if the provider still remembers the person.
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	expect(await sessionCookie(page)).toBeUndefined();

	await page.goto('/games');
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await signIn(page, 'ben');
	await expect(page).toHaveURL('/games');
});

for (const next of ['https://evil.example', '//evil.example', '/\\evil.example']) {
	test(`/auth/login?next=${next} leads to /games after signing in`, async ({ page }) => {
		await page.goto(`/auth/login?next=${encodeURIComponent(next)}`);
		await signIn(page, 'anna');
		await expect(page).toHaveURL('/games');
	});
}

test('a path in next is kept', async ({ page }) => {
	await page.goto(`/auth/login?next=${encodeURIComponent('/games?view=shelf')}`);
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/games?view=shelf');
});

test('a callback with a wrong state gives 400 and no session', async ({ request }) => {
	const login = await request.get('/auth/login', { maxRedirects: 0 });
	expect(login.status()).toBe(303);
	expect(login.headers()['location']).toMatch(new RegExp(`^${provider}/`));

	const callback = await request.get('/auth/callback?code=some-code&state=wrong', {
		maxRedirects: 0
	});
	expect(callback.status()).toBe(400);
	const cookies = callback.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
	expect(cookies.some((h) => h.value.startsWith('brb_session='))).toBe(false);

	const protectedPage = await request.get('/games', { maxRedirects: 0 });
	expect(protectedPage.status()).toBe(303);
	expect(protectedPage.headers()['location']).toBe('/auth/login?next=%2Fgames');
});

test('a callback without a sign-in before it gives 400', async ({ request }) => {
	const callback = await request.get('/auth/callback?code=x&state=y', { maxRedirects: 0 });
	expect(callback.status()).toBe(400);
});

for (const [name, order] of [['first', [0, 1]], ['second', [1, 0]]] as const) {
	test(`two tabs sign in at the same time, the ${name} one first: both reach their target`, async ({ page, context }) => {
		const tabs = [page, await context.newPage()];
		const targets = ['/games', '/diary'];
		for (const [i, tab] of tabs.entries()) {
			await tab.goto(targets[i]);
			await expect(tab).toHaveURL(new RegExp(`^${provider}/interaction/`));
		}
		for (const i of order) {
			await signIn(tabs[i], 'anna');
			await expect(tabs[i]).toHaveURL(targets[i]);
		}
		const names = (await context.cookies(`${app}/auth/callback`)).map((cookie) => cookie.name);
		expect(names.filter((name) => name.startsWith('brb_login'))).toEqual([]);
	});
}

test('signing out only works by POST from the app’s own page', async ({ page }) => {
	await page.goto('/games');
	await signIn(page, 'anna');
	await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();

	const link = await page.request.get('/auth/logout', { maxRedirects: 0 });
	expect(link.status()).toBe(405);
	const foreign = await page.request.post('/auth/logout', {
		headers: { origin: 'https://evil.example' },
		form: { something: '1' },
		maxRedirects: 0
	});
	expect(foreign.status()).toBe(403);

	await page.goto('/games');
	await expect(page).toHaveURL('/games');
	await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
});

test('every sign-in gets a new session token, the old one is invalid afterwards', async ({
	page,
	request
}) => {
	await page.goto('/games');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/games');
	const first = (await sessionCookie(page))!.value;

	// Second sign-in without signing out first: the provider remembers and does not ask.
	await page.goto('/auth/login');
	await expect(page).toHaveURL('/games');
	const second = (await sessionCookie(page))!.value;
	expect(second).not.toBe(first);

	const old = await request.get('/games', {
		headers: { cookie: `brb_session=${first}` },
		maxRedirects: 0
	});
	expect(old.status()).toBe(303);
	const current = await request.get('/games', {
		headers: { cookie: `brb_session=${second}` },
		maxRedirects: 0
	});
	expect(current.status()).toBe(200);
});

test('session cookie: HttpOnly, SameSite=Lax, 30 days, without Secure on http', async ({ page }) => {
	await page.goto('/games');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/games');

	const cookie = (await sessionCookie(page))!;
	expect(cookie.httpOnly).toBe(true);
	expect(cookie.sameSite).toBe('Lax');
	expect(cookie.secure).toBe(false);
	expect(cookie.path).toBe('/');
	const days = (cookie.expires - Date.now() / 1000) / 86_400;
	expect(days).toBeGreaterThan(29.9);
	expect(days).toBeLessThanOrEqual(30);

	// The cookie with the login state is gone after signing in.
	const names = (await page.context().cookies(`${app}/auth/callback`)).map((c) => c.name);
	expect(names.filter((name) => name.startsWith('brb_login'))).toEqual([]);
});

test('the database knows only the hash of the token and the configured issuer', async ({
	page
}) => {
	await page.goto('/games');
	await signIn(page, 'anna');
	await expect(page).toHaveURL('/games');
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

test('/ redirects to /games', async ({ request }) => {
	const response = await request.get('/', { maxRedirects: 0 });
	expect([307, 308]).toContain(response.status());
	expect(response.headers()['location']).toBe('/games');
});

test('/healthz can still be reached without signing in', async ({ request }) => {
	const response = await request.get('/healthz', { maxRedirects: 0 });
	expect(response.status()).toBe(200);
});
