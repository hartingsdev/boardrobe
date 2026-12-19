import { expect, test, type Page } from '@playwright/test';

const ui = 'http://127.0.0.1:4176';

async function signIn(page: Page, path = '/spiele') {
	await page.goto(path);
	await page.getByRole('button', { name: 'anna' }).click();
	await expect(page).toHaveURL(path);
	// Die Adresse stimmt schon, bevor das Stylesheet da ist. Gemessen wird erst danach.
	await page.waitForLoadState();
}

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Bereiche' });

/** Breite, die der Seite bleibt: am Rechner ohne den Streifen für die Bildlaufleiste. */
const pageWidth = (page: Page) => page.evaluate(() => document.body.getBoundingClientRect().width);

const overflow = async (page: Page) =>
	Math.max(0, (await page.evaluate(() => document.documentElement.scrollWidth)) - (await pageWidth(page)));

test.describe('App-Rahmen', () => {
	test.describe('am Handy', () => {
		// Wie auf echten Geräten: die Bildlaufleiste liegt über der Seite und braucht keinen Platz.
		test.use({ isMobile: true, hasTouch: true });

		for (const width of [320, 390, 719]) {
			test(`bei ${width} px liegt die Navigation unten`, async ({ page }) => {
				await page.setViewportSize({ width, height: 800 });
				await signIn(page);
				const box = (await navigation(page).boundingBox())!;
				expect(box.x).toBe(0);
				expect(box.width).toBe(width);
				expect(box.height).toBeLessThan(100);
				expect(box.y + box.height).toBe(800);
				expect(await overflow(page)).toBe(0);
			});
		}
	});

	for (const width of [720, 768, 1280]) {
		test(`bei ${width} px liegt die Navigation oben, der Name links und die Bereiche rechts`, async ({ page }) => {
			await page.setViewportSize({ width, height: 800 });
			await signIn(page);
			const box = (await navigation(page).boundingBox())!;
			expect(box).toMatchObject({ x: 0, y: 0 });
			expect(box.height).toBeLessThan(80);
			const brand = (await navigation(page).getByText('Brettspiele').boundingBox())!;
			expect(brand.x).toBeLessThan(40);
			const links = await navigation(page).getByRole('link').all();
			const boxes = await Promise.all(links.map(async (link) => (await link.boundingBox())!));
			expect(boxes[0].x).toBeGreaterThan(brand.x + brand.width);
			const last = boxes.at(-1)!;
			expect(last.x + last.width).toBeGreaterThan((await pageWidth(page)) - 40);
			for (const { y } of boxes) expect(y).toBe(boxes[0].y);
			// Beim Rollen bleibt sie da.
			await page.evaluate(() => {
				document.body.style.minHeight = '3000px';
				scrollTo(0, 900);
			});
			expect((await navigation(page).boundingBox())!.y).toBe(0);
			expect(await overflow(page)).toBe(0);
		});
	}

	test('unten stehen Symbol und Text, oben nur der Text', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await signIn(page);
		const icons = navigation(page).getByRole('link').locator('svg');
		await expect(icons).toHaveCount(4);
		for (const icon of await icons.all()) await expect(icon).toBeVisible();
		await expect(navigation(page).getByText('Brettspiele')).toBeHidden();
		const drawn = await icons.locator('path').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
		expect(new Set(drawn).size).toBe(4);
		await page.setViewportSize({ width: 768, height: 800 });
		for (const icon of await icons.all()) await expect(icon).toBeHidden();
	});

	test('jeder Eintrag führt zu einer Seite und ist dort markiert', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await signIn(page);
		await expect(navigation(page).getByRole('link')).toHaveText([
			'Spiele',
			'Tagebuch',
			'Statistik',
			'Mehr'
		]);
		for (const name of ['Tagebuch', 'Statistik', 'Mehr', 'Spiele']) {
			const link = navigation(page).getByRole('link', { name });
			expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
			await link.click();
			await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
			await expect(page).toHaveTitle(`${name} – Brettspiele`);
			await expect(navigation(page).locator('[aria-current=page]')).toHaveText(name);
		}
	});

	test('der erste Tabstopp springt zum Inhalt', async ({ page }) => {
		await signIn(page);
		await page.reload();
		await page.keyboard.press('Tab');
		const skip = page.getByRole('link', { name: 'Zum Inhalt springen' });
		await expect(skip).toBeFocused();
		await expect(skip).toBeInViewport();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('main')).toBeFocused();
	});

	test('eine unbekannte Adresse zeigt eine deutsche Fehlerseite im Rahmen', async ({ page }) => {
		await signIn(page);
		const response = await page.goto('/spiele/gibt/es/nicht');
		expect(response!.status()).toBe(404);
		await expect(page.getByRole('heading', { name: 'Diese Seite gibt es nicht' })).toBeVisible();
		await expect(page.getByText('Vielleicht wurde sie gelöscht')).toBeVisible();
		// Der Bereich ist am Anfang des Pfads erkennbar.
		await expect(navigation(page).locator('[aria-current=page]')).toHaveText('Spiele');
		await page.getByRole('link', { name: 'Zur Startseite' }).click();
		await expect(page).toHaveURL('/spiele');
	});

	test('eine gescheiterte Anmeldung zeigt deutschen Text und einen Weg zurück', async ({ page }) => {
		const response = await page.goto('/auth/callback?code=x&state=y');
		expect(response!.status()).toBe(400);
		await expect(page.getByText('Die Anmeldung ist fehlgeschlagen')).toBeVisible();
		await page.getByRole('link', { name: 'Noch einmal versuchen' }).click();
		await expect(page.getByRole('button', { name: 'anna' })).toBeVisible();
	});

	test('Caprasimo und Instrument Sans kommen von der App, und niemand sonst wird gefragt', async ({ page }) => {
		await signIn(page);
		const urls: string[] = [];
		page.on('request', (request) => urls.push(request.url()));
		await page.goto('/tagebuch');
		await page.evaluate(() => document.fonts.ready);
		const loaded = await page.evaluate(() =>
			[...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll(/['"]/g, ''))
		);
		expect(loaded).toEqual(expect.arrayContaining(['Caprasimo', 'Instrument Sans Variable']));
		await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-family', /^"?Caprasimo/);
		expect(urls.some((url) => url.endsWith('.woff2'))).toBe(true);
		expect(urls.filter((url) => !url.startsWith('http://127.0.0.1:4173/') && !url.startsWith('data:'))).toEqual([]);
	});

	test('beide Schriften haben Umlaute, ß und deutsche Satzzeichen', async ({ page }) => {
		await signIn(page);
		const missing = await page.evaluate(async () => {
			const context = document.createElement('canvas').getContext('2d')!;
			const found: string[] = [];
			// Caprasimo kennt kein großes ß und von den Zeichen östlicher Sprachen nur Š und š.
			const german = 'ÄÖÜäöüß„“–…éèñçŠš';
			for (const [family, text] of [['Caprasimo', german], ['Instrument Sans Variable', `${german}ẞŁőžş`]]) {
				await document.fonts.load(`40px "${family}"`, text);
				for (const char of text) {
					// Fehlt das Zeichen, kommt es aus der Ersatzschrift, und die ist hier zweimal verschieden breit.
					const widths = ['monospace', 'serif', 'sans-serif'].map((fallback) => {
						context.font = `40px "${family}", ${fallback}`;
						return context.measureText(char).width;
					});
					if (new Set(widths).size > 1) found.push(`${family}: ${char}`);
				}
			}
			return found;
		});
		expect(missing).toEqual([]);
	});

	test('Farben folgen der Systemeinstellung', async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await signIn(page);
		const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
		expect(await background()).toBe('rgb(255, 255, 255)');
		await page.emulateMedia({ colorScheme: 'dark' });
		expect(await background()).toBe('rgb(27, 24, 51)');
	});

	test('Manifest, Symbole, Lizenz und robots.txt sind ohne Anmeldung da', async ({ request }) => {
		const manifest = await (await request.get('/manifest.webmanifest')).json();
		const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons;
		expect(icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`).sort()).toEqual([
			'192x192 any',
			'192x192 maskable',
			'512x512 any',
			'512x512 maskable'
		]);
		for (const src of [...icons.map((icon) => icon.src), '/icons/apple-touch-icon.png']) {
			const response = await request.get(src);
			expect(response.status()).toBe(200);
			expect(response.headers()['content-type']).toBe('image/png');
			const size = (await response.body()).readUInt32BE(16);
			expect(size).toBe(Number(/\d+/.exec(src)?.[0] ?? 180));
		}
		for (const font of ['caprasimo', 'instrument-sans']) {
			expect(await (await request.get(`/licenses/${font}.txt`)).text()).toContain('SIL Open Font License');
		}
		expect(await (await request.get('/robots.txt')).text()).toMatch(/User-agent: \*\nDisallow: \/\n/);
	});
});

test.describe('Bausteine', () => {
	const sheet = (page: Page) => page.getByRole('dialog', { name: 'Ein Blatt' });
	const opener = (page: Page) => page.getByRole('button', { name: 'Blatt öffnen' });

	let errors: Error[];

	test.beforeEach(async ({ page }) => {
		errors = [];
		page.on('pageerror', (error) => errors.push(error));
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto(ui);
		await expect(opener(page)).toBeVisible();
	});

	test.afterEach(() => expect(errors).toEqual([]));

	test('Sheet fängt den Fokus, schließt mit Escape und gibt ihn zurück', async ({ page }) => {
		await opener(page).focus();
		await page.keyboard.press('Enter');
		await expect(sheet(page)).toBeVisible();
		for (let i = 0; i < 12; i++) {
			// Zwischen letztem und erstem Element liegt die Browserleiste, dann ist es `body`.
			const inside = await page.evaluate(() => {
				const active = document.activeElement;
				return active === document.body || !!active?.closest('dialog');
			});
			expect(inside).toBe(true);
			await page.keyboard.press('Tab');
		}
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toBeHidden();
		await expect(opener(page)).toBeFocused();
		// Der gebundene Wert ist mitgegangen: es lässt sich wieder öffnen.
		await page.keyboard.press('Enter');
		await expect(sheet(page)).toBeVisible();
	});

	test('Sheet schließt mit dem Knopf und neben dem Blatt, nicht beim Ziehen nach draußen', async ({
		page
	}) => {
		await opener(page).click();
		const close = sheet(page).getByRole('button', { name: 'Schließen' });
		const box = (await close.boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
		await close.click();
		await expect(sheet(page)).toBeHidden();

		await opener(page).click();
		await sheet(page).getByText('Inhalt des Blatts').hover();
		await page.mouse.down();
		await page.mouse.move(195, 20);
		await page.mouse.up();
		await expect(sheet(page)).toBeVisible();

		await page.mouse.click(195, 20);
		await expect(sheet(page)).toBeHidden();
		await expect(opener(page)).toBeFocused();
	});

	test('ein abgebrochener Dateidialog im Inhalt schließt das Sheet nicht', async ({ page }) => {
		await opener(page).click();
		await sheet(page)
			.getByRole('textbox', { name: 'Notiz' })
			.evaluate((input) => input.dispatchEvent(new Event('cancel', { bubbles: true })));
		await page.waitForTimeout(100);
		await expect(sheet(page)).toBeVisible();
	});

	test('Sheet gibt den Fokus auch zurück, wenn es offen entfernt wird', async ({ page }) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Blatt entfernen' }).click();
		await expect(sheet(page)).toHaveCount(0);
		await expect(opener(page)).toBeFocused();
	});

	test('Sheet liegt am Handy unten, sonst mittig, und der Hintergrund rollt nicht', async ({ page }) => {
		await opener(page).click();
		const phone = (await sheet(page).boundingBox())!;
		expect(phone.x).toBe(0);
		expect(phone.width).toBe(await pageWidth(page));
		await expect
			.poll(async () => {
				const box = (await sheet(page).boundingBox())!;
				return box.y + box.height;
			})
			.toBe(800);

		await page.mouse.move(195, 20);
		await page.mouse.wheel(0, 400);
		await page.waitForTimeout(150);
		expect(await page.evaluate(() => scrollY)).toBe(0);

		await page.setViewportSize({ width: 768, height: 800 });
		const desktop = (await sheet(page).boundingBox())!;
		expect(desktop.width).toBe(500);
		expect(desktop.x).toBe(((await pageWidth(page)) - 500) / 2);
		expect(desktop.y).toBeCloseTo((800 - desktop.height) / 2, 0);

		await page.keyboard.press('Escape');
		await page.mouse.wheel(0, 400);
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
	});

	test('eine Meldung bleibt bei offenem Sheet sichtbar', async ({ page }) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Melden im Blatt' }).click();
		const toast = page.getByText('Gespeichert', { exact: true });
		await expect(toast).toBeVisible();
		// Sichtbar heißt auch: nichts liegt darüber, und das Blatt macht die Meldung nicht stumm.
		const state = await toast.evaluate((element) => {
			const region = element.closest<HTMLElement>('[role=status]')!;
			const box = element.getBoundingClientRect();
			element.style.pointerEvents = 'auto';
			const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
			return { onTop: top === element, inDialog: !!region.closest('dialog[open]') };
		});
		expect(state).toEqual({ onTop: true, inDialog: true });
		// Oben im Fenster, damit sie die Knöpfe unten im Blatt nie verdeckt.
		expect((await toast.boundingBox())!.y).toBeLessThan(40);
	});

	test('eine Meldung lässt sich schließen, im Blatt und außerhalb', async ({ page }) => {
		const dismiss = page.getByRole('button', { name: 'Meldung schließen' });
		await page.getByRole('button', { name: 'Melden', exact: true }).click();
		const box = (await dismiss.boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
		await dismiss.click();
		await expect(page.getByText('Außerhalb')).toHaveCount(0);

		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Melden im Blatt' }).click();
		await dismiss.click();
		await expect(page.getByText('Gespeichert', { exact: true })).toHaveCount(0);
		await expect(sheet(page)).toBeVisible();
	});

	test('eine im Blatt vorgelesene Meldung wird nach dem Schließen nicht wiederholt', async ({
		page
	}) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Melden im Blatt' }).click();
		const spoken = page.getByRole('status').filter({ hasText: 'Gespeichert' });
		await expect(spoken).toHaveCount(1);
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toBeHidden();
		// Weiter zu sehen, aber nicht mehr in einer Ausgabe, die vorgelesen wird.
		await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
		await expect(spoken).toHaveCount(0);
		// Eine neue Meldung mit demselben Weg wird wieder vorgelesen.
		await page.getByRole('button', { name: 'Melden', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Außerhalb' })).toBeVisible();
	});

	test('autofocus im Inhalt bekommt beim Öffnen den Fokus', async ({ page }) => {
		await page.goto(`${ui}/?autofokus`);
		await opener(page).click();
		await expect(sheet(page).getByRole('textbox', { name: 'Notiz' })).toBeFocused();
	});

	test('Kästchen und Radioknöpfe haben mit ihrer Beschriftung 44 px', async ({ page }) => {
		for (const role of ['checkbox', 'radio'] as const) {
			const input = page.getByRole(role, { name: 'Nackt' });
			const label = page.locator('label').filter({ has: input });
			expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
			await label.click();
			await expect(input).toBeChecked();
		}
	});

	test('die Seite springt nicht, wenn ein Blatt die Bildlaufleiste wegnimmt', async ({ page }) => {
		expect(
			await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter)
		).toBe('stable');
	});

	test('eine Meldung überlebt das Schließen des Sheets und verschwindet dann', async ({ page }) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Fertig' }).click();
		await expect(sheet(page)).toBeHidden();
		const toast = page.getByRole('status').filter({ hasText: 'Fertig' });
		await expect(toast).toBeVisible();
		await expect(toast).toHaveCount(0, { timeout: 8000 });
	});

	test('Segmented ist eine Radiogruppe mit Pfeiltasten und 44 px je Option', async ({ page }) => {
		for (const width of [320, 390]) {
			await page.setViewportSize({ width, height: 800 });
			for (const option of await page.locator('fieldset label').all()) {
				const box = (await option.boundingBox())!;
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
			}
			expect(await overflow(page)).toBe(0);
		}
		const group = page.getByRole('group', { name: 'Anzahl' });
		await expect(group.getByRole('radio')).toHaveCount(8);
		await expect(group.getByRole('radio', { name: 'Alle' })).toBeChecked();
		await group.getByText('4').click();
		await page.keyboard.press('ArrowRight');
		await expect(group.getByRole('radio', { name: '5' })).toBeChecked();
		// Die Werte behalten ihren Typ.
		await expect(page.getByTestId('werte')).toHaveText('[5,"kurz",false]');
	});

	test('ein Formular überträgt die Werte aller Bausteine', async ({ page }) => {
		const toggle = page.getByRole('button', { name: 'Nur hier' });
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		const title = page.getByRole('textbox', { name: 'Titel', exact: true });
		await title.fill('Azur');
		await page.getByRole('button', { name: 'Speichern' }).click();
		await expect(page.getByTestId('gesendet')).toHaveText(
			'[["anzahl","0"],["dauer","kurz"],["fest","ja"],["titel","Azur"],["ort","Hier"]]'
		);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await page.getByRole('button', { name: 'Speichern' }).click();
		await expect(page.getByTestId('gesendet')).toContainText('["hier","ja"]');
	});

	test('ein gesperrter Toggle lässt sich nicht schalten und behält seinen Zustand im Formular', async ({ page }) => {
		const locked = page.getByRole('button', { name: 'Gesperrt', exact: true });
		await expect(locked).toBeDisabled();
		await expect(locked).toHaveAttribute('aria-pressed', 'false');
		await locked.click({ force: true });
		await expect(locked).toHaveAttribute('aria-pressed', 'false');
		// Gedrückt bleibt er gedrückt und sendet seinen Wert; ungedrückt sendet er nichts.
		const fixed = page.getByRole('button', { name: 'Gesperrt und gedrückt' });
		await expect(fixed).toBeDisabled();
		await expect(fixed).toHaveAttribute('aria-pressed', 'true');
		await expect(fixed).toHaveCSS('border-top-style', 'solid');
		await expect(locked).toHaveCSS('border-top-style', 'dashed');
		await page.getByRole('button', { name: 'Speichern' }).click();
		const sent = await page.getByTestId('gesendet').textContent();
		expect(sent).toContain('["fest","ja"]');
		expect(sent).not.toContain('gesperrt');
	});

	test('Field verbindet Beschriftung, Hinweis und Fehler mit dem Eingabefeld', async ({ page }) => {
		const title = page.getByRole('textbox', { name: 'Titel', exact: true });
		await expect(title).toHaveAttribute('aria-invalid', 'true');
		await expect(title).toHaveAccessibleDescription(
			'Steht auf der Packung Bitte gib einen Titel an.'
		);
		await expect(title).toHaveCSS('border-top-color', 'rgb(176, 27, 54)');
		const place = page.getByRole('combobox', { name: 'Ort' });
		await expect(place).not.toHaveAttribute('aria-invalid');
		await expect(place).not.toHaveAttribute('aria-describedby');
	});
});
