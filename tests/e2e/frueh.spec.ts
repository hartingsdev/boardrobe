import { expect, test, type Page } from '@playwright/test';
import { keyFor, newLocation, provider, signInAs, unique, withDb } from '../support/api';

// Ein Formular, das abgeschickt wird, bevor die Seite bereit ist (langsames Netz, kalter Start),
// darf weder seine Eingaben verlieren noch ins Leere laufen. Die Tests halten dafür das JavaScript
// zurück, tippen und geben es dann frei.

async function account(page: Page) {
	const user = unique('frueh').replace(' ', '-');
	await signInAs(page.context(), user);
	return { key: keyFor(user), user };
}

/** Öffnet die Seite, ohne dass ihr JavaScript läuft; `release` gibt es frei und wartet, bis die Seite bereit ist. */
async function openWithoutScripts(page: Page, path: string) {
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	await page.route('**/_app/**/*.js', async (route) => {
		await gate;
		await route.continue();
	});
	await page.goto(path, { waitUntil: 'commit' });
	// Merkzeichen: Nach einem Neuladen der Seite wäre es weg.
	await page.waitForLoadState('domcontentloaded');
	await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
	return {
		release: async () => {
			open();
			// Ein Formular, das gleich zu einer anderen Seite führt (Abmelden), zerstört den Kontext schon hier.
			await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits).catch(() => true)).toBe(true);
		}
	};
}

const sameDocument = (page: Page) =>
	page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument === true);
const locationCount = (name: string) =>
	withDb((db) => (db.prepare('SELECT COUNT(*) AS n FROM locations WHERE name = ?').get(name) as { n: number }).n);

test('ein früher Tipp auf „Standort anlegen“ ohne Namen zeigt die Meldung, sobald die Seite bereit ist', async ({ page }) => {
	await account(page);
	const { release } = await openWithoutScripts(page, '/spiele');
	const button = page.getByRole('button', { name: 'Standort anlegen' });
	await button.click();
	// Schon jetzt ist zu sehen, dass der Tipp angekommen ist.
	await expect(button).toBeDisabled();
	await release();
	await expect(page.getByText('Gib einen Namen ein.')).toBeVisible();
	await expect(button).toBeEnabled();
	expect(await sameDocument(page)).toBe(true);
});

test('ein früher Tipp auf „Standort anlegen“ legt den eingegebenen Namen an', async ({ page }) => {
	await account(page);
	const name = `${unique('Zuhause')} ${process.pid}`;
	const { release } = await openWithoutScripts(page, '/spiele');
	await page.getByLabel('Name des Standorts').fill(name);
	await page.getByRole('button', { name: 'Standort anlegen' }).click();
	expect(locationCount(name)).toBe(0);
	await release();
	await expect(page.getByRole('link', { name: 'Spiel hinzufügen' })).toBeVisible();
	expect(locationCount(name)).toBe(1);
	expect(await sameDocument(page)).toBe(true);
});

test('ein früher Tipp mit Enter im Namensfeld geht ebenso nicht verloren', async ({ page }) => {
	await account(page);
	const name = `${unique('Keller')} ${process.pid}`;
	const { release } = await openWithoutScripts(page, '/spiele');
	await page.getByLabel('Name des Standorts').fill(name);
	await page.getByLabel('Name des Standorts').press('Enter');
	await release();
	await expect(page.getByRole('link', { name: 'Spiel hinzufügen' })).toBeVisible();
	expect(locationCount(name)).toBe(1);
	expect(await sameDocument(page)).toBe(true);
});

test('ein früher Tipp auf „Spiel hinzufügen“ legt das Spiel an', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	const { release } = await openWithoutScripts(page, '/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await release();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	await expect(page.getByRole('status').filter({ hasText: '„Azul“ steht jetzt im Regal.' })).toBeVisible();
	expect(await sameDocument(page)).toBe(true);
});

test('ein früher Tipp auf „Abmelden“ meldet ab, sobald die Seite bereit ist', async ({ page }) => {
	await account(page);
	const { release } = await openWithoutScripts(page, '/mehr');
	await page.evaluate(() => sessionStorage.setItem('entwurf:partie', JSON.stringify({ account: 1, url: '/x', values: 'Notiz' })));
	await page.getByRole('button', { name: 'Abmelden' }).click();
	await release();
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.goto('/healthz');
	expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('Notiz');
});
