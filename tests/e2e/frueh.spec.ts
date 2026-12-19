import { expect, test, type Page } from '../support/test';
import { keyFor, newGame, newLocation, provider, restOk, signInAs, unique, withDb } from '../support/api';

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

// Wer vor der Bereitschaft der Seite etwas wählt, wählt es für das Formular, nicht für Svelte: Beim
// Hydratisieren setzt Svelte eine Auswahl auf ihren Anfangswert zurück. Die gewählten Werte müssen
// danach wieder da sein, auch ohne dass jemand schon abgeschickt hat.
const gameRow = (title: string) =>
	withDb(
		(db) =>
			db.prepare('SELECT location_id AS locationId, color, played_before AS playedBefore FROM games WHERE title = ?').get(title) as
				| { locationId: number; color: number | null; playedBefore: number | null }
				| undefined
	);

test('ein früh gewählter Standort im Spielformular bleibt gewählt, auch ohne Tipp', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'AAA');
	const keller = await newLocation(key, 'Keller');
	const { release } = await openWithoutScripts(page, '/spiele/neu');
	const place = page.getByLabel('Standort');
	await place.selectOption('Keller');
	await release();
	await expect(place).toHaveValue(String(keller));
	// Auch der Anfangswert danach ist wieder wählbar.
	await place.selectOption('AAA');
	await expect(place).not.toHaveValue(String(keller));
});

test('ein früh gewählter Standort, Farbe und „Schon gespielt“ werden mit dem frühen Tipp gespeichert', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'AAA');
	const keller = await newLocation(key, 'Keller');
	const title = unique('Früh');
	const { release } = await openWithoutScripts(page, '/spiele/neu');
	await page.getByLabel('Titel').fill(title);
	await page.getByLabel('Standort').selectOption('Keller');
	await page.getByRole('radio', { name: 'Ja', exact: true }).check();
	await page.getByRole('group', { name: 'Farbe des Plakats' }).getByRole('radio').nth(3).check();
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await release();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	expect(gameRow(title)).toEqual({ locationId: keller, color: 3, playedBefore: 1 });
});

test('ein früher Druck auf einen Zahlenknopf gilt, auch mit zwei Drücken auf denselben', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	const title = unique('Zahlen');
	const { release } = await openWithoutScripts(page, '/spiele/neu');
	await page.getByLabel('Titel').fill(title);
	const best = page.getByRole('group', { name: 'Am besten mit' });
	const three = best.getByRole('button', { name: '3', exact: true });
	await three.click();
	// Schon jetzt sieht der Knopf gedrückt aus.
	await expect(three).toHaveAttribute('aria-pressed', 'true');
	const four = best.getByRole('button', { name: '4', exact: true });
	await four.click();
	await four.click();
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await release();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	expect(withDb((db) => db.prepare('SELECT best_players AS best FROM games WHERE title = ?').pluck().get(title))).toBe('[3]');
});

test('das Formular für Partien lässt sich vor der Bereitschaft der Seite nicht bedienen', async ({ page }) => {
	// Es steht im Blatt, das erst mit JavaScript aufgeht. Deshalb gibt es dort keine frühe Wahl, die
	// verloren gehen könnte; die Auswahlen des Formulars (Spiel, Standort, Mitspieler) laufen über
	// dieselbe Wiederherstellung wie das Spielformular (tests/unit/early-submit.test.ts).
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Zuhause'), { title: 'Azul' });
	const { release } = await openWithoutScripts(page, '/tagebuch/neu');
	await expect(page.getByLabel('Spiel', { exact: true })).toBeHidden();
	await release();
	await expect(page.getByRole('dialog', { name: 'Partie eintragen' }).getByLabel('Spiel', { exact: true })).toBeVisible();
});

test('ein früh gesetztes Kästchen bleibt gesetzt', async ({ page }) => {
	await account(page);
	const { release } = await openWithoutScripts(page, '/mehr/zugaenge');
	const box = page.getByLabel('Darf nur lesen');
	await box.check();
	await release();
	await expect(box).toBeChecked();
	await page.getByLabel('Wofür ist der Schlüssel?').fill('Nur lesen');
	await page.getByRole('button', { name: 'Schlüssel anlegen' }).click();
	await expect(page.getByText(/^bsp_/)).toBeVisible();
	await expect(page.getByText('Nur lesen', { exact: true }).first()).toBeVisible();
	await page.getByRole('button', { name: 'Fertig' }).click();
	await expect(page.getByRole('main')).toContainText('Nur lesen');
	await expect(page.getByRole('main')).toContainText('Nur lesen, angelegt am');
});

test('ein früh gewählter Standort beim Wiederherstellen eines archivierten Spiels gilt', async ({ page }) => {
	const { key } = await account(page);
	const home = await newLocation(key, 'AAA');
	const keller = await newLocation(key, 'Keller');
	const game = await newGame(key, home, { title: 'Archiv' });
	await restOk(key, 'POST', `/games/${game.id}/archive`);
	// Nur wenn der Standort gelöscht wurde, muss beim Wiederherstellen ein neuer gewählt werden.
	withDb((db) => db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(game.id));
	const { release } = await openWithoutScripts(page, '/mehr/archiv');
	await page.getByLabel('Standort').selectOption('Keller');
	await page.getByRole('button', { name: 'Wiederherstellen: Archiv' }).click();
	await release();
	await expect.poll(() => gameRow('Archiv')?.locationId).toBe(keller);
});

// Lädt das JavaScript der Seite nie (Verbindung weg, Datei fehlt), sind Formulare nicht tot: Nach einem
// Ladefehler oder einigen Sekunden gehen sie so ab, wie sie ohne JavaScript abgehen würden.
test.describe('wenn das JavaScript nie bereit wird', () => {
	// Die Tests brechen das Laden selbst ab.
	test.use({ expectedErrors: /Failed to fetch dynamically imported module/ });

	test('ein Ladefehler lässt den frühen Tipp sofort ohne JavaScript abgehen', async ({ page }) => {
		await account(page);
		const name = `${unique('Ohne')} ${process.pid}`;
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/spiele');
		await page.getByLabel('Name des Standorts').fill(name);
		await page.getByRole('button', { name: 'Standort anlegen' }).click();
		await expect.poll(() => locationCount(name)).toBe(1);
		await expect(page.getByRole('link', { name: 'Spiel hinzufügen' })).toBeVisible();
	});

	test('auch Abmelden geht dann', async ({ page }) => {
		await account(page);
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/mehr');
		await page.getByRole('button', { name: 'Abmelden' }).click();
		await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	});

	test('ein Formular, das nach dem Ladefehler abgeschickt wird, geht gleich ab', async ({ page }) => {
		await account(page);
		const name = `${unique('Spät')} ${process.pid}`;
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/spiele');
		// Der Ladefehler ist da, bevor jemand tippt.
		await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits)).toBe(true);
		await page.getByLabel('Name des Standorts').fill(name);
		await page.getByRole('button', { name: 'Standort anlegen' }).click();
		await expect.poll(() => locationCount(name)).toBe(1);
	});

	test('bleibt das JavaScript hängen, geht der Tipp nach einigen Sekunden ab', async ({ page }) => {
		await account(page);
		const name = `${unique('Hängt')} ${process.pid}`;
		await page.clock.install();
		let hold!: () => void;
		const forever = new Promise<void>((resolve) => (hold = resolve));
		await page.route('**/_app/**/*.js', async (route) => {
			await forever;
			await route.abort();
		});
		await page.goto('/spiele', { waitUntil: 'commit' });
		await page.getByLabel('Name des Standorts').fill(name);
		await page.getByRole('button', { name: 'Standort anlegen' }).click();
		await expect(page.getByRole('button', { name: 'Standort anlegen' })).toBeDisabled();
		expect(locationCount(name)).toBe(0);
		await page.clock.fastForward(4_000);
		expect(locationCount(name)).toBe(0);
		await page.clock.fastForward(10_000);
		await expect.poll(() => locationCount(name)).toBe(1);
		hold();
	});

	test('ein Ladefehler, nach dem die Seite doch noch bereit wird, behält frühe Auswahlen und macht Knöpfe wieder ehrlich', async ({ page }) => {
		const { key } = await account(page);
		await newLocation(key, 'AAA');
		const keller = await newLocation(key, 'Keller');
		const { release } = await openWithoutScripts(page, '/spiele/neu');
		const place = page.getByLabel('Standort');
		await place.selectOption('Keller');
		const three = page.getByRole('group', { name: 'Am besten mit' }).getByRole('button', { name: '3', exact: true });
		await three.click();
		// Schon jetzt sieht der Knopf gedrückt aus, obwohl er noch nichts tut.
		await expect(three).toHaveAttribute('aria-pressed', 'true');

		// Eine andere Datei der Seite lässt sich nicht laden: Die Seite gibt auf, ist aber noch nicht tot.
		await page.evaluate(() => {
			const script = document.createElement('script');
			script.src = '/gibt-es-nicht.js';
			document.head.append(script);
		});
		await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits)).toBe(true);

		// Der Knopf zeigt wieder, was gilt: nichts gedrückt. Die Auswahl der Liste bleibt gemerkt, der Knopf nicht.
		await expect(three).toHaveAttribute('aria-pressed', 'false');
		expect(await page.evaluate(() => (window as any).earlyChoices.map((choice: { kind: string }) => choice.kind))).toEqual(['select']);
		// Ein weiterer Druck ändert nichts, solange nichts auf ihn hört.
		await three.click();
		await expect(three).toHaveAttribute('aria-pressed', 'false');

		// Wird die Seite nun doch bereit, kehrt die Auswahl zurück, und die Seite stimmt mit dem Sichtbaren überein.
		await release();
		await expect.poll(() => page.evaluate(() => (window as any).earlyChoices === undefined)).toBe(true);
		await expect(place).toHaveValue(String(keller));
		await expect(three).toHaveAttribute('aria-pressed', 'false');
		await three.click();
		await expect(three).toHaveAttribute('aria-pressed', 'true');
		await page.getByLabel('Titel').fill('Nach dem Ladefehler');
		await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
		await expect(page).toHaveURL(/\/spiele\/\d+$/);
		expect(gameRow('Nach dem Ladefehler')?.locationId).toBe(keller);
		expect(withDb((db) => db.prepare("SELECT best_players FROM games WHERE title = 'Nach dem Ladefehler'").pluck().get())).toBe('[3]');
	});

	test('das Formular für Schlüssel bleibt gesperrt', async ({ page }) => {
		await account(page);
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/mehr/zugaenge');
		const button = page.getByRole('button', { name: 'Schlüssel anlegen' });
		await expect(button).toBeDisabled();
		const name = page.getByLabel('Wofür ist der Schlüssel?');
		await name.fill('Verloren');
		await name.press('Enter');
		await page.waitForTimeout(500);
		await expect(button).toBeDisabled();
		expect(
			withDb((db) => (db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE name = 'Verloren'").get() as { n: number }).n)
		).toBe(0);
	});
});
