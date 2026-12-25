import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '../support/test';
import { app, freshUser, keyFor, provider, rest, restOk, signInAs } from '../support/api';
import { germanUser, layoutFaults, notGerman, seedGerman, TITLES, type GermanData } from '../support/german';
import { visit } from '../support/ready';

// The interface in German: every page, sheet, form, empty state and many messages, each with a German browser and no
// choice in the account. On every one of them: no word that is not German (tests/support/german.ts), and the layout at
// all four widths, light and dark. A page is loaded once and then made wider, so this is much shorter than
// layout.spec.ts, which does the same for English with a load per width.
//
// With LAYOUT_SCREENSHOTS=<folder> every page is photographed at 390 px.

test.use({ locale: 'de-DE', reducedMotion: 'reduce' });
test.describe.configure({ mode: 'parallel' });

const WIDTHS = { 320: 640, 390: 800, 768: 1024, 1280: 900 };

async function expectGerman(page: Page) {
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	expect(await notGerman(page), 'only German').toEqual([]);
}

let fx: GermanData;

interface Area {
	name: string;
	user?: () => string;
	path: () => string;
	prepare?: (page: Page) => Promise<unknown>;
	/** A text that has to be there; most of all where `prepare` leads to it. */
	shows: string | RegExp;
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const save = (page: Page) => button(page, 'Speichern').click();
const suggest = (page: Page) => button(page, /^Was spielen wir\?/).click();
const openAll = async (page: Page) => {
	const parts = page.locator('summary:visible');
	await expect(parts.first()).toBeVisible();
	for (const part of await parts.all()) await part.click();
};

const AREAS: Area[] = [
	{ name: 'Spiele', path: () => '/games', shows: 'Angaben fehlen' },
	{ name: 'Spiele gefiltert', path: () => '/games?players=2&minutes=60', shows: /Treffer/ },
	{ name: 'Spiele ohne Treffer', path: () => '/games?q=xyz', shows: 'Kein Spiel passt' },
	{ name: 'Spiele, von Filtern ausgeblendet', user: () => fx.known, path: () => '/games?q=azul&players=7', shows: '1 Titel enthält „azul“, passt aber nicht zu den anderen Filtern.' },
	{ name: 'Spiele, ähnliche ausgeblendet', user: () => fx.known, path: () => '/games?q=azzul&players=7', shows: 'Kein genauer Treffer für „azzul“. 1 ähnlicher Titel passt nicht zu den anderen Filtern.' },
	{ name: 'Spiele, nur ähnliche', path: () => '/games?q=azzul', shows: 'Kein genauer Treffer für „azzul“.' },
	{ name: 'Vorschlag', path: () => '/games?players=3&minutes=60', prepare: suggest, shows: 'Das spielen wir' },
	{ name: 'Vorschlag ohne Angaben', user: () => fx.oneGame, path: () => '/games?players=3&minutes=60', prepare: suggest, shows: /Personenzahl und Spielzeit fehlen hier/ },
	{ name: 'Vorschlag, nichts passt', user: () => fx.known, path: () => '/games?players=7', prepare: suggest, shows: 'Keins deiner Spiele passt zu siebt.' },
	{
		name: 'Vorschlag, keins mehr',
		user: () => fx.oneGame,
		path: () => '/games',
		prepare: async (page) => {
			await suggest(page);
			await button(page, 'Was anderes').click();
		},
		shows: 'Das war das einzige, das passt'
	},
	{ name: 'Tagebuch', path: () => '/diary', shows: 'Mo, 14. Dezember' },
	{ name: 'Statistik', path: () => '/stats', shows: 'Wer gewonnen hat' },
	{ name: 'Statistik, ganze Liste', path: () => '/stats?list=open', shows: 'Alle auswählen' },
	{
		name: 'Statistik, Auswahl',
		path: () => '/stats?list=open',
		prepare: (page) => button(page, 'Alle auswählen').click(),
		shows: /Spiele ausgewählt/
	},
	{ name: 'Meins', path: () => '/more', shows: 'Dein Konto' },
	{ name: 'Spiel', path: () => `/games/${fx.bare}`, shows: 'Noch keine Partie eingetragen' },
	{ name: 'Spiel mit allem', path: () => `/games/${fx.full}`, prepare: openAll, shows: 'Am besten mit 3 oder 4, eher nicht mit 7' },
	{ name: 'Spiel im Archiv', path: () => `/games/${fx.archived}`, shows: 'Im Archiv, nicht mehr im Regal.' },
	{ name: 'Spiel hinzufügen', path: () => '/games/new', prepare: openAll, shows: 'Schon vor der App gespielt?' },
	{ name: 'Spiel ändern', path: () => `/games/${fx.full}/edit`, prepare: openAll, shows: /Komplexität: Leicht, ergibt sich aus der Zahl|Komplexität: Mittel, ergibt sich aus der Zahl/ },
	{
		name: 'Spiel mit Fehler',
		path: () => `/games/${fx.bare}/edit`,
		prepare: async (page) => {
			await page.getByLabel('Personen ab').fill('viele');
			await save(page);
		},
		shows: 'Die Personenzahl muss eine ganze Zahl von 1 bis 999 sein.'
	},
	{
		name: 'Spiel ohne Titel',
		path: () => '/games/new',
		prepare: (page) => page.locator('form').getByRole('button', { name: 'Spiel hinzufügen' }).click(),
		shows: 'Gib einen Titel ein.'
	},
	{
		name: 'Neue Kategorie im Formular',
		path: () => `/games/${fx.bare}/edit`,
		prepare: (page) => page.getByRole('combobox', { name: 'Kategorien' }).pressSequentially('xyz'),
		shows: '„xyz“ anlegen'
	},
	{
		name: 'Eingaben verwerfen',
		path: () => '/diary/new',
		prepare: async (page) => {
			await page.getByLabel('Notiz').fill('xyz');
			await button(page, 'Schließen').click();
		},
		shows: 'Eingaben verwerfen?'
	},
	{ name: 'Erweiterung hinzufügen', path: () => `/games/${fx.full}/expansions/new`, shows: 'Ohne den Titel des Spiels.' },
	{
		name: 'Erweiterung mit Fehler',
		path: () => `/games/${fx.full}/expansions/${fx.expansion}`,
		prepare: async (page) => {
			await page.getByLabel('Link zu den Regeln').fill('example.org');
			await save(page);
		},
		shows: 'Der Link zu den Regeln muss eine ganze Adresse sein, die mit https:// oder http:// anfängt.'
	},
	{ name: 'Partie eintragen', path: () => '/diary/new', shows: 'Wie war’s heute?' },
	{
		name: 'Partie, passte nicht',
		path: () => `/diary/new?game=${fx.full}`,
		prepare: async (page) => {
			await button(page, 'Passte nicht').click();
			await page.getByRole('dialog').getByLabel('Ort', { exact: true }).selectOption('Woanders …');
			const field = page.getByRole('combobox', { name: 'Wer hat gespielt?' });
			for (const name of ['Anna', 'Jonas']) {
				await field.fill(name);
				await field.press('Enter');
			}
			await field.fill('Theodora');
		},
		shows: '„Theodora“ zu deinen Leuten'
	},
	{ name: 'Kooperative Partie', path: () => `/diary/new?game=${fx.coop}`, shows: 'Habt ihr gewonnen?' },
	{
		name: 'Partie ohne Spiel',
		path: () => '/diary/new',
		prepare: (page) => page.getByRole('dialog').getByRole('button', { name: /[Ee]intragen$/ }).click(),
		shows: 'Wähle ein Spiel.'
	},
	{ name: 'Partie ändern', path: () => `/diary/${fx.play}`, shows: 'Woran lag’s?' },
	{ name: 'Partie löschen', path: () => `/diary/${fx.play}`, prepare: (page) => button(page, 'Löschen').click(), shows: 'Diese Partie löschen?' },
	{ name: 'Orte', path: () => '/more/locations', shows: /Stammplatz, \d+ Spiele/ },
	{ name: 'Ort', path: () => `/more/locations?edit=${fx.location}`, shows: 'Zum Stammplatz machen' },
	{
		name: 'Ort mit Spielen löschen',
		path: () => `/more/locations?edit=${fx.location}`,
		prepare: async (page) => {
			await button(page, 'Löschen').click();
			await button(page, 'Ja, löschen').click();
		},
		shows: 'Hier stehen noch Spiele. Stell sie zuerst woanders hin.'
	},
	{
		name: 'Ort doppelt',
		path: () => '/more/locations',
		prepare: async (page) => {
			await page.getByLabel('Neuer Ort').fill('Keller');
			await button(page, 'Ort hinzufügen').click();
		},
		shows: 'Einen Ort namens „Keller“ gibt es schon.'
	},
	{ name: 'Leute', path: () => '/more/players', shows: 'Neue Person' },
	{ name: 'Person', path: () => `/more/players?edit=${fx.player}`, shows: 'Von der Liste nehmen' },
	{ name: 'Kategorien', path: () => '/more/categories', shows: 'Neue Kategorie' },
	{ name: 'Kategorie', path: () => `/more/categories?edit=${fx.category}`, prepare: (page) => button(page, 'Löschen').click(), shows: /Zusammenlegen mit/ },
	{ name: 'Stichwörter', path: () => '/more/tags', shows: 'Neues Stichwort' },
	{ name: 'Archiv', path: () => '/more/archive', shows: 'Zurück ins Regal' },
	{ name: 'KI verbinden', path: () => '/more/access', shows: 'Deine Schlüssel' },
	...['Claude Code', 'Codex', 'Andere'].map((agent) => ({
		name: `KI verbinden, ${agent}`,
		path: () => '/more/access',
		prepare: (page: Page) => page.getByRole('radio', { name: agent }).check(),
		shows: /Schlüssel/
	})),
	{ name: 'Schlüssel erneuern', path: () => '/more/access', prepare: (page) => button(page, /^Erneuern: /).first().click(), shows: 'Der alte gilt dann sofort nicht mehr.' },
	{ name: 'Schlüssel sperren', path: () => '/more/access', prepare: (page) => button(page, /^Sperren: /).first().click(), shows: 'Ja, sperren' },
	{ name: 'Regal teilen', path: () => '/more/share', shows: 'Spiele von Kim' },
	{ name: 'Regal teilen, ohne Link', user: () => fx.oneGame, path: () => '/more/share', shows: 'Noch kein Link' },
	{ name: 'Link löschen', path: () => '/more/share', prepare: (page) => button(page, /^Löschen: Silvesterrunde/).click(), shows: 'Diesen Link endgültig löschen?' },
	{ name: 'Link ohne Ende', user: () => fx.oneGame, path: () => '/more/share', prepare: (page) => page.getByRole('radio', { name: 'Ohne Ende' }).check(), shows: 'Bis du ihn löschst.' },
	{ name: 'Geteiltes Regal', path: () => fx.shared, shows: '10 Spiele, nach Spielzeit sortiert' },
	{ name: 'Geteiltes Regal gefiltert', path: () => `${fx.shared}?players=3&minutes=60`, shows: 'Am besten zu dritt' },
	{ name: 'Geteiltes Regal, nur ähnliche', path: () => `${fx.shared}?q=azzul`, shows: 'Kein genauer Treffer für „azzul“.' },
	{ name: 'Geteiltes Regal ohne Treffer', path: () => `${fx.shared}?q=xyz`, shows: 'Kein Spiel passt' },
	{ name: 'Geteiltes Regal, Link gilt nicht', path: () => '/s/falsch', shows: 'Nicht mehr verfügbar' },
	{ name: 'Geteiltes Regal, leer', path: () => fx.sharedEmpty, shows: 'Ein Spieleregal' },
	{ name: 'Link gilt nicht mehr', path: () => '/s/xyz', shows: 'Nicht mehr verfügbar' },
	{ name: 'Kopie sichern', path: () => '/more/export', shows: 'Datei herunterladen' },
	{ name: 'Was ist neu', path: () => '/more/whats-new', shows: 'Boardrobe spricht jetzt Deutsch.' },
	{ name: 'Über die App', path: () => '/more/about', shows: 'Verwendete Software' },
	{ name: 'Seite gibt es nicht', path: () => '/no-such-page', shows: 'Diese Seite gibt es nicht' },
	{ name: 'Spiel gibt es nicht', path: () => '/games/999999', shows: 'Dieses Spiel gibt es nicht.' },
	{ name: 'Anmeldung fehlgeschlagen', path: () => '/auth/callback?code=x&state=y', shows: 'Die Anmeldung hat nicht geklappt oder ist abgelaufen. Melde dich noch einmal an.' },
	{ name: 'Leer, Ort fehlt', user: () => fx.nothing, path: () => '/games', shows: 'Leg zuerst einen Ort an' },
	{ name: 'Leer, Spiele', user: () => fx.onlyLocation, path: () => '/games', shows: 'Noch nichts im Regal' },
	{ name: 'Leer, Tagebuch', user: () => fx.oneGame, path: () => '/diary', shows: 'Spiel und Datum reichen.' },
	{ name: 'Leer, Partie ohne Regal', user: () => fx.nothing, path: () => '/diary', shows: 'Dafür brauchst du erst ein Spiel im Regal.' },
	{ name: 'Leer, Statistik', user: () => fx.nothing, path: () => '/stats', shows: 'Noch nichts zu zählen' },
	{ name: 'Leer, erste Partie', user: () => fx.oneGame, path: () => '/stats', shows: 'Trag deine erste Partie ein' },
	{ name: 'Leer, Meins', user: () => fx.nothing, path: () => '/more', shows: 'Noch niemand dabei' },
	{ name: 'Leer, Orte', user: () => fx.nothing, path: () => '/more/locations', shows: 'Noch kein Ort' },
	{ name: 'Leer, Leute', user: () => fx.nothing, path: () => '/more/players', shows: 'Noch niemand dabei' },
	{ name: 'Leer, Stichwörter', user: () => fx.nothing, path: () => '/more/tags', shows: 'Noch kein Stichwort' },
	{ name: 'Leer, Archiv', user: () => fx.nothing, path: () => '/more/archive', shows: 'Das Archiv ist leer' }
];

test.describe('Every page', () => {
	test.beforeAll(async () => {
		fx = await seedGerman();
	});

	for (const colorScheme of ['light', 'dark'] as const) {
		test.describe(colorScheme, () => {
			test.use({ colorScheme });

			for (const area of AREAS) {
				test(area.name, async ({ page }) => {
					await signInAs(page.context(), area.user?.() ?? fx.user);
					await page.setViewportSize({ width: 390, height: WIDTHS[390] });
					// Ready before it is used: what a step fills in or presses must not fall into the start of the page.
					await visit(page, area.path());
					await area.prepare?.(page);
					await expect(page.getByText(area.shows).filter({ visible: true }).first()).toBeVisible();
					await page.evaluate(() => document.fonts.ready);
					await expectGerman(page);

					const folder = process.env.LAYOUT_SCREENSHOTS;
					if (folder) {
						mkdirSync(folder, { recursive: true });
						await page.screenshot({ path: join(folder, `${area.name.replace(/[^\p{L}\d]+/gu, '-')}-390-${colorScheme}.png`) });
					}
					const faults: string[] = [];
					for (const [width, height] of Object.entries(WIDTHS)) {
						await page.setViewportSize({ width: Number(width), height });
						faults.push(...(await page.evaluate(layoutFaults, 44)).map((fault) => `${width} px: ${fault}`));
						// Other words at other widths, for example a short label.
						faults.push(...(await notGerman(page)).map((text) => `${width} px: ${text}`));
						// Names, roles and contrast hardly depend on the width; the narrowest and the widest differ most.
						if (width !== '320' && width !== '1280') continue;
						const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
						faults.push(...violations.map(({ id, nodes }) => `${width} px: ${id} at ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`));
					}
					expect(faults).toEqual([]);
				});
			}
		});
	}
});

test('from the first location to an archived game, every message is German', async ({ page }) => {
	await signInAs(page.context(), germanUser('german-walk'));
	const says = async (text: string | RegExp) => {
		await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
		await expectGerman(page);
	};
	await page.goto('/games');
	await page.getByLabel('Name des Orts').fill('Zuhause');
	await button(page, 'Ort hinzufügen').click();
	await says('Noch nichts im Regal');
	await page.goto('/games/new');
	await page.getByLabel('Titel').fill('Azul');
	await page.locator('form').getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await says('„Azul“ steht jetzt im Regal.');
	await page.getByRole('link', { name: 'Partie eintragen' }).click();
	const players = page.getByRole('combobox', { name: 'Wer hat gespielt?' });
	for (const name of ['Anna', 'Ben']) {
		await players.fill(name);
		await players.press('Enter');
	}
	await players.press('Tab');
	await page.getByRole('group', { name: 'Wer hat gewonnen?' }).getByRole('button', { name: 'Anna' }).click();
	await button(page, 'Super').click();
	await page.getByRole('dialog').getByRole('button', { name: /[Ee]intragen$/ }).last().click();
	await says('Partie eingetragen');
	await page.goto('/diary');
	await says('Anna hat gewonnen');
	await page.goto('/games');
	await page.getByRole('link', { name: /Azul/ }).first().click();
	await page.getByRole('link', { name: 'Ändern' }).first().click();
	await says(/Ein archiviertes Spiel steht nicht mehr im Regal/);
	await button(page, 'Archivieren').click();
	await says('„Azul“ ist jetzt im Archiv.');
	await page.goto('/more/archive');
	await button(page, 'Zurück ins Regal: Azul').click();
	await says('„Azul“ steht wieder im Regal: Zuhause');
	await page.goto('/more/access');
	await page.getByLabel('Wofür ist der Schlüssel?').fill('Testschlüssel');
	await button(page, 'Schlüssel erstellen').last().click();
	await says('Dein neuer Schlüssel „Testschlüssel“');
	await page.goto('/more/share');
	await page.getByLabel('Für wen ist der Link?').fill('Silvesterrunde');
	await button(page, 'Link erstellen').click();
	await says('Link erstellt. Du kannst ihn jetzt kopieren oder teilen.');
	await button(page, /^Löschen: Silvesterrunde/).click();
	await button(page, 'Ja, löschen').click();
	await says('Link gelöscht. Er funktioniert ab sofort nicht mehr.');
});

test('without an answer from the server, the message is German too', async ({ page }) => {
	const user = germanUser('german-offline');
	const key = keyFor(user);
	await restOk(key, 'POST', '/locations', { name: 'Zuhause' }, 201);
	await signInAs(page.context(), user);
	await page.goto('/games');
	// Before the page is ready, the link would be an ordinary one.
	await page.waitForFunction(() => window.earlySubmits === undefined);
	// What a proxy says, without a message of the app: SvelteKit would show “Internal Error”. The data of the layout alone,
	// which it asks for next, arrives; otherwise it would load the whole page from the server instead.
	await page.route('**/more/__data.json**', (route) =>
		new URL(route.request().url()).searchParams.get('x-sveltekit-invalidated') === '1'
			? route.continue()
			: route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
	);
	await page.getByRole('navigation').getByRole('link', { name: 'Meins' }).filter({ visible: true }).first().click();
	await expect(page.getByText('Versuch es in ein paar Minuten noch einmal.')).toBeVisible();
	await expectGerman(page);
});

test.describe('The choice of a language', () => {
	const at = (page: Page) => page.getByRole('heading', { level: 1 });
	const choose = async (page: Page, language: string) => {
		await page.getByRole('radio', { name: language }).click();
	};
	/** Another device: its own cookies and its own language. */
	const device = async (browser: Browser, user: string, options: object) => {
		const context = await browser.newContext(options);
		await signInAs(context, user);
		return context.newPage();
	};

	test('applies at once and on every device, and can go back to the browser', async ({ browser }) => {
		const user = freshUser('language');
		const phone = await device(browser, user, { locale: 'de-DE', baseURL: app });
		const laptop = await device(browser, user, { locale: 'en-GB', baseURL: app });
		await phone.goto('/more');
		await laptop.goto('/more');
		await expect(at(phone)).toHaveText('Meins');
		await expect(at(laptop)).toHaveText('My stuff');
		await expect(phone.getByRole('radio', { name: 'Wie im Browser' })).toBeChecked();

		await choose(phone, 'English');
		await expect(at(phone)).toHaveText('My stuff');
		await expect(phone.locator('html')).toHaveAttribute('lang', 'en');
		// Back where it was chosen, not at the top.
		await expect(phone.getByRole('radio', { name: 'English' })).toBeChecked();
		await expect(phone.getByRole('radio', { name: 'English' })).toBeFocused();
		await expect(phone.getByRole('group', { name: 'Language' })).toBeInViewport();
		// Also after moving on inside the app, without loading the page again.
		await phone.getByRole('link', { name: /^People/ }).click();
		await expect(at(phone)).toHaveText('People');

		await laptop.reload();
		await expect(laptop.getByRole('radio', { name: 'English' })).toBeChecked();
		await choose(laptop, 'Deutsch');
		await expect(at(laptop)).toHaveText('Meins');
		await phone.goto('/diary');
		await expect(at(phone)).toHaveText('Tagebuch');

		await choose(laptop, 'Wie im Browser');
		await expect(at(laptop)).toHaveText('My stuff');
		await phone.reload();
		await expect(at(phone)).toHaveText('Tagebuch');
		await Promise.all([phone, laptop].map((page) => page.context().close()));
	});

	test('leaves everything where it is after a tap, from any position', async ({ page }) => {
		await signInAs(page.context(), freshUser('language-place'));
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/more');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		const group = page.locator('#language');
		const place = async () => {
			const { y, height } = (await group.boundingBox())!;
			return { y: Math.round(y), height: Math.round(height) };
		};
		await page.route('**/more?/language', async (route) => {
			// A slow answer: long enough to look at the page meanwhile.
			await new Promise((resolve) => setTimeout(resolve, 500));
			await route.continue();
		});
		const from = async (scroll: number, language: string, title: string, save: string) => {
			await page.evaluate((y) => scrollTo(0, y), scroll);
			const before = await place();
			const sent = page.waitForRequest((request) => request.method() === 'POST');
			// By position, because `click` of the locator may scroll first.
			const option = (await group.locator('label', { hasText: language }).boundingBox())!;
			await page.mouse.click(option.x + option.width / 2, option.y + option.height / 2);
			await sent;
			// The button for the arrow keys does not flash up meanwhile and push the rest down.
			await expect(page.getByRole('button', { name: save })).toHaveCount(0);
			expect(await place()).toEqual(before);
			await expect(at(page)).toHaveText(title);
			await expect(page.getByRole('radio', { name: language })).toBeFocused();
			// Up to one pixel: browsers scroll by whole ones, the page is laid out in fractions.
			await expect.poll(async () => Math.abs((await place()).y - before.y)).toBeLessThanOrEqual(1);
		};
		await from(270, 'English', 'My stuff', 'Sprache speichern');
		await from(330, 'Deutsch', 'Meins', 'Save language');
	});

	test('the last of two quick taps counts', async ({ page }) => {
		const user = freshUser('language-quick');
		await signInAs(page.context(), user);
		await page.goto('/more');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		await choose(page, 'English');
		await expect(at(page)).toHaveText('My stuff');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		await page.route('**/more?/language', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 300));
			await route.continue();
		});
		// To another language and at once back to the one the page is in.
		await choose(page, 'Deutsch');
		await choose(page, 'English');
		await page.waitForEvent('load');
		await expect(at(page)).toHaveText('My stuff');
		await expect(page.getByRole('radio', { name: 'English' })).toBeChecked();
		await page.reload();
		await expect(at(page)).toHaveText('My stuff');
	});

	test('says so when it could not be saved, and offers to try again', async ({ page }) => {
		await signInAs(page.context(), freshUser('language-offline'));
		await page.goto('/more');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		await page.route('**/more?/language', (route) => route.abort());
		await choose(page, 'English');
		await expect(page.locator('#language').getByRole('alert')).toBeVisible();
		await expect(at(page)).toHaveText('Meins');
		await page.unroute('**/more?/language');
		// Back to the language of the page: that is sent as well, and the message goes.
		// The message already goes when it is sent; the page is loaded anew after the answer, and only the new one counts.
		await Promise.all([page.waitForEvent('load'), choose(page, 'Wie im Browser')]);
		await expect(page.locator('#language').getByRole('alert')).toHaveCount(0);
		await expect(at(page)).toHaveText('Meins');

		await page.waitForFunction(() => window.earlySubmits === undefined);
		await page.route('**/more?/language', (route) => route.abort());
		await choose(page, 'English');
		await expect(page.locator('#language').getByRole('alert')).toBeVisible();
		await page.unroute('**/more?/language');
		await page.getByRole('button', { name: 'Sprache speichern' }).click();
		await expect(at(page)).toHaveText('My stuff');
	});

	test('works without JavaScript', async ({ browser }) => {
		const page = await device(browser, freshUser('language-plain'), { locale: 'de-DE', baseURL: app, javaScriptEnabled: false });
		await page.goto('/more');
		await expect(at(page)).toHaveText('Meins');
		await choose(page, 'English');
		await page.getByRole('button', { name: 'Sprache speichern' }).click();
		await expect(at(page)).toHaveText('My stuff');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		await choose(page, 'Deutsch');
		await page.getByRole('button', { name: 'Save language' }).click();
		await expect(at(page)).toHaveText('Meins');
		await page.context().close();
	});

	test('waits for the button when chosen with the arrow keys', async ({ page }) => {
		await signInAs(page.context(), freshUser('language-keys'));
		await page.goto('/more');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		const save = page.getByRole('button', { name: 'Sprache speichern' });
		await expect(save).toHaveCount(0);
		let sent = 0;
		page.on('request', (request) => request.method() === 'POST' && sent++);
		await page.getByRole('radio', { name: 'Wie im Browser' }).focus();
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByRole('radio', { name: 'English' })).toBeChecked();
		await expect(save).toBeVisible();
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByRole('radio', { name: 'Deutsch' })).toBeFocused();
		await page.keyboard.press('ArrowRight');
		expect(sent).toBe(0);
		await page.keyboard.press('Tab');
		await expect(save).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(at(page)).toHaveText('My stuff');
		expect(sent).toBe(1);
	});

	test('reaches an open tab with its next page, and a rejected form keeps its inputs', async ({ page, context }) => {
		const user = freshUser('language-tabs');
		await restOk(keyFor(user), 'POST', '/locations', { name: 'Zuhause' }, 201);
		await signInAs(context, user);
		const other = await context.newPage();
		await other.goto('/more');
		await page.goto('/games');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		await choose(other, 'English');
		await expect(at(other)).toHaveText('My stuff');
		const link = (name: string) => page.getByRole('navigation').getByRole('link', { name }).filter({ visible: true }).first();
		// Hovering loads ahead, but leaves the page as it is.
		await Promise.all([page.waitForResponse(/diary\/__data\.json/), link('Tagebuch').hover()]);
		await expect(at(page)).toHaveText('Spiele');
		await link('Tagebuch').click();
		await expect(at(page)).toHaveText('Diary');
		await expect(page).toHaveURL(/\/diary$/);
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		await page.goBack();
		await expect(at(page)).toHaveText('Games');

		await page.goto('/games/new');
		await page.waitForFunction(() => window.earlySubmits === undefined);
		await page.getByLabel('Title').fill('Azul');
		// Rejected by the server: more players at least than at most.
		await page.locator('[name=minPlayers]').fill('5');
		await page.locator('[name=maxPlayers]').fill('2');
		await choose(other, 'Deutsch');
		await expect(at(other)).toHaveText('Meins');
		await page.locator('form').getByRole('button', { name: 'Add game' }).click();
		await expect(page.getByLabel('Titel')).toHaveValue('Azul');
		await expect(page.getByText(/Deine Eingaben sind noch da/)).toBeVisible();
		await page.locator('form').getByRole('button', { name: 'Spiel hinzufügen' }).click();
		await expect(page.locator('[aria-invalid=true]').first()).toBeVisible();
		await expectGerman(page);
	});

	test('leaves a page as it is when a form without a draft is rejected', async ({ page, context }) => {
		const user = freshUser('language-rejected');
		const key = keyFor(user);
		const { id } = await restOk(key, 'POST', '/locations', { name: 'Zuhause' }, 201);
		await restOk(key, 'POST', '/games', { title: 'Azul', locationId: id }, 201);
		await signInAs(context, user);
		await page.goto(`/more/locations?edit=${id}`);
		await page.waitForFunction(() => window.earlySubmits === undefined);
		const name = page.getByRole('dialog').getByLabel('Name');
		await name.fill('Dachboden');
		const other = await context.newPage();
		await other.goto('/more');
		await choose(other, 'English');
		await expect(at(other)).toHaveText('My stuff');
		await page.getByRole('dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
		await button(page, 'Ja, löschen').click();
		// The one sentence is in the new language already, but the reason is there and so is what was typed.
		await expect(page.getByText('There are still games at this location.')).toBeVisible();
		await expect(name).toHaveValue('Dachboden');
	});

	test('keeps the draft of a form', async ({ page }) => {
		const user = freshUser('language-draft');
		await restOk(keyFor(user), 'POST', '/locations', { name: 'Zuhause' }, 201);
		await signInAs(page.context(), user);
		await page.goto('/games/new');
		await page.getByLabel('Titel').fill('Azul');
		await page.route('**/games/new*', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
		await page.locator('form').getByRole('button', { name: 'Spiel hinzufügen' }).click();
		await expect(page.getByText('Deine Eingaben sind noch da.')).toBeVisible();
		await page.unroute('**/games/new*');

		await page.goto('/more');
		await choose(page, 'English');
		await expect(at(page)).toHaveText('My stuff');
		await page.goto('/games/new');
		await expect(page.getByText('Your entries are still here. Save them again.')).toBeVisible();
		await expect(page.getByLabel('Title')).toHaveValue('Azul');
	});
});

test('requests in both languages at the same time never mix', async () => {
	const pages = await Promise.all(
		Array.from({ length: 40 }, async (_, index) => {
			const german = index % 2 === 0;
			const response = await fetch(`${app}/no-such-page-${index}`, { headers: { 'accept-language': german ? 'de' : 'en' } });
			return { german, vary: response.headers.get('vary'), html: await response.text() };
		})
	);
	for (const { german, vary, html } of pages) {
		expect(html).toContain(`<html lang="${german ? 'de' : 'en'}"`);
		expect(html.includes('Diese Seite gibt es nicht')).toBe(german);
		expect(html.includes('This page doesn’t exist')).toBe(!german);
		expect(vary).toContain('Accept-Language');
	}
});

test('REST and MCP stay in English for a German account', async () => {
	const key = keyFor(freshUser('german-rest'));
	const german = { 'accept-language': 'de-DE' };
	expect((await rest(key, 'POST', '/games', { title: '' }, german)).body).toMatchObject({ error: { message: 'Enter a title.' } });
	expect((await rest(key, 'GET', '/games/999999', undefined, german)).body).toMatchObject({ error: { message: 'This game doesn’t exist.' } });
	const unknown = await fetch(`${app}/api/v1/nothing`, { headers: { ...german, accept: 'application/json' } });
	expect(await unknown.text()).not.toContain('Vielleicht');
});

test('a first sign-in with a German browser starts with German categories', async ({ page }) => {
	await page.goto('/more/categories');
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: 'lena' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kategorien');
	for (const name of ['Familie', 'Strategie', 'Party', 'Thematisch', 'Abstrakt', 'Kinder', 'Konflikt', 'Sammelspiel']) {
		await expect(page.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();
	}
	await expect(page.getByRole('link', { name: /^Family/ })).toHaveCount(0);
});
