import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { keyFor, restOk, signInAs } from '../support/api';

// Qualität des Layouts, unabhängig vom jetzigen Aussehen: Es gilt für jede Gestaltung der App. Die Prüfung
// wählt darum nach Rolle, Text und Aufbau der Seite, nie nach Klassen, Farben oder Maßen aus dem Theme.
//
// Für alle Bereiche, die Details, die Formulare, die Standorte und die Schlüssel, mit 100 Spielen, bei 320,
// 390, 768 und 1280 px, hell und dunkel:
//  - kein seitliches Scrollen,
//  - jedes sichtbare Bedienelement mindestens 44 px hoch,
//  - keine Verstöße gegen WCAG 2.1 A und AA (axe).
//
// Mit LAYOUT_SCREENSHOTS=<Ordner> legt jeder Lauf zusätzlich ein Bildschirmfoto dort ab.

const WIDTHS = [320, 390, 768, 1280] as const;
const SCHEMES = ['light', 'dark'] as const;
const HEIGHT: Record<(typeof WIDTHS)[number], number> = { 320: 640, 390: 800, 768: 1024, 1280: 900 };
const TAP = 44;

interface Fixture {
	user: string;
	key: string;
	game: { id: number; title: string };
	/** Das Spiel mit dem Titel ohne Leerzeichen: der härteste Fall für schmale Bereiche. */
	long: { id: number; title: string };
	location: number;
}
let fx: Fixture;

// Jeder Prozess legt sein eigenes Konto an (`keyFor` hängt die Prozessnummer an); die Tests laufen parallel.
test.describe.configure({ mode: 'parallel' });

/** 100 Spiele, wie eine Sammlung sie hat: alle Dauern, Komplexitäten und Schlagwörter, lange Titel, an zwei Standorten. */
function collection() {
	const named = [
		'Azul',
		'Catan',
		'Carcassonne',
		'Wingspan',
		'Pandemie',
		'Dominion',
		'Agricola',
		'Codenames',
		'Terraforming Mars',
		'Das verrückte Labyrinth',
		'Die Siedler von Catan: Städte und Ritter, Erweiterung für fünf bis sechs Spieler (Sonderausgabe)',
		'Nochmallangeraneinandergeschriebenerwortbestandteiletitelohneleerzeichenzumumbrechen'
	];
	const durations = [20, 30, 45, 60, 90, 150, null];
	const complexities = ['leicht', 'mittel', 'schwer', null] as const;
	const tags = [[], ['Legespiel'], ['Kartenspiel'], ['Würfelspiel'], ['Sechsecke'], ['Familie', 'Kinder'], ['Strategie']];
	return Array.from({ length: 100 }, (_, index) => {
		const minPlayers = 1 + (index % 3);
		const maxPlayers = minPlayers + 1 + (index % 4);
		const known = index % 9 !== 0;
		return {
			title: named[index] ?? `Spiel ${String(index + 1).padStart(3, '0')}`,
			location: index % 7 === 0 ? 'Keller' : 'Zuhause',
			...(known ? { minPlayers, maxPlayers } : {}),
			...(known && index % 2 === 0 ? { bestPlayers: [minPlayers + 1], poorPlayers: maxPlayers > minPlayers + 1 ? [maxPlayers] : [] } : {}),
			...(durations[index % durations.length] ? { maxMinutes: durations[index % durations.length] } : {}),
			...(complexities[index % complexities.length] ? { complexity: complexities[index % complexities.length] } : {}),
			tags: tags[index % tags.length],
			...(index % 5 === 0 ? { note: 'Eine Notiz zum Spiel, die auch in den Details erscheint und etwas länger ist.' } : {}),
			...(index % 4 === 0 && known ? { estimated: ['minPlayers', 'maxPlayers'] } : {})
		};
	});
}

async function seed() {
	const user = 'layout';
	const key = keyFor(user);
	const location: number = (await restOk(key, 'POST', '/locations', { name: 'Zuhause' }, 201)).id;
	await restOk(key, 'POST', '/locations', { name: 'Keller' }, 201);
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows: collection() });
	const games: { id: number; title: string }[] = (await restOk(key, 'GET', '/games')).games;
	expect(games).toHaveLength(100);
	// Partien mit Mitspielern und Notizen, damit Tagebuch, Statistik und Details gefüllt sind.
	for (const [index, game] of games.slice(0, 14).entries()) {
		for (let count = 0; count <= index % 3; count += 1) {
			await restOk(
				key,
				'POST',
				'/plays',
				{
					gameId: game.id,
					playedOn: `2026-1${index % 2}-${String(1 + ((index + count) % 28)).padStart(2, '0')}`,
					newPlayers: ['Anna', 'Ben', 'Clara'].slice(0, 1 + (index % 3)),
					note: index % 2 ? 'Knapp, aber schön.' : null
				},
				201
			);
		}
	}
	// Archivierte Spiele für die Seite „Archivierte Spiele“; zwei Schlüssel für die Seite der Zugänge.
	for (const game of games.slice(60, 63)) await restOk(key, 'POST', `/games/${game.id}/archive`, {});
	keyFor(user, true);
	const long = games.find(({ title }) => title.startsWith('Nochmallang')) ?? games[0];
	fx = { user, key, game: games.find(({ title }) => title === 'Azul') ?? games[0], long, location };
}

interface Area {
	name: string;
	path: () => string;
	/** Woran man erkennt, dass die Seite (auch ein Blatt darauf) steht. */
	ready: (page: Page) => ReturnType<Page['locator']>;
	/** Steht in einem Blatt (`dialog`), bei dieser Breite? */
	sheet?: (width: number) => boolean;
	/** Steht ab 1100 px in der rechten Spalte (`aside`)? */
	column?: boolean;
}

const heading = (name: string) => (page: Page) => page.getByRole('heading', { name, level: 1 });
const AREAS: Area[] = [
	{ name: 'Spiele', path: () => '/spiele', ready: heading('Spiele'), column: true },
	{ name: 'Tagebuch', path: () => '/tagebuch', ready: heading('Tagebuch') },
	{ name: 'Statistik', path: () => '/statistik', ready: heading('Statistik') },
	{ name: 'Statistik, ganze Liste', path: () => '/statistik?liste=offen', ready: (page) => page.getByRole('dialog'), sheet: () => true },
	{ name: 'Mehr', path: () => '/mehr', ready: heading('Mehr') },
	{
		name: 'Details',
		path: () => `/spiele/${fx.game.id}`,
		ready: (page) => page.getByRole('heading', { name: fx.game.title, level: 2 }),
		// Bis 1099 px ein Blatt, darüber die rechte Spalte.
		sheet: (width) => width < 1100,
		column: true
	},
	{
		name: 'Details, Titel ohne Leerzeichen',
		path: () => `/spiele/${fx.long.id}`,
		ready: (page) => page.getByRole('heading', { name: fx.long.title, level: 2 }),
		sheet: (width) => width < 1100,
		column: true
	},
	{ name: 'Formular: Spiel anlegen', path: () => '/spiele/neu', ready: (page) => page.getByLabel('Titel') },
	{
		name: 'Formular: Spiel ändern',
		path: () => `/spiele/${fx.game.id}/bearbeiten`,
		ready: (page) => page.getByLabel('Titel')
	},
	{ name: 'Formular: Partie eintragen', path: () => '/tagebuch/neu', ready: (page) => page.getByRole('dialog', { name: 'Partie eintragen' }), sheet: () => true },
	{ name: 'Standorte', path: () => '/mehr/standorte', ready: heading('Standorte') },
	{ name: 'Standort bearbeiten', path: () => `/mehr/standorte?bearbeiten=${fx.location}`, ready: (page) => page.getByRole('dialog'), sheet: () => true },
	{ name: 'Mitspieler', path: () => '/mehr/mitspieler', ready: heading('Mitspieler') },
	{ name: 'Archivierte Spiele', path: () => '/mehr/archiv', ready: heading('Archivierte Spiele') },
	{ name: 'Zugänge für KI und API', path: () => '/mehr/zugaenge', ready: heading('Zugänge für KI und API') }
];

/** Läuft im Browser: alles, was die Prüfungen über die Seite wissen wollen. */
function inspectPage(tap: number) {
	const isVisible = (element: Element) => {
		if (!(element as HTMLElement).checkVisibility({ visibilityProperty: true })) return false;
		const box = element.getBoundingClientRect();
		// Nur für Vorleseprogramme versteckt (1 px) oder ohne Fläche: nichts, worauf man tippt.
		return box.width > 1 && box.height > 1;
	};
	const describe = (element: Element) => {
		const name = (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
		const role = element.getAttribute('role') ?? (element as HTMLInputElement).type ?? '';
		return `${element.tagName.toLowerCase()}${role ? `[${role}]` : ''} „${name}“`;
	};

	// 1. Seitliches Scrollen: die Seite selbst, der Inhalt, jedes offene Blatt und jeder Bereich, der innen scrollt
	// (der Inhalt eines Blatts, die rechte Spalte, die Leiste): jedes sichtbare Element, dessen Überlauf nicht
	// sichtbar bleibt (`overflow-x` ist nicht `visible`) und dessen Inhalt breiter ist als es selbst. Was nur für
	// Vorleseprogramme da ist (1 px, abgeschnitten), zählt nicht; das filtert `isVisible`.
	const scrolling: string[] = [];
	const overflows = (element: Element) => element.scrollWidth > element.clientWidth + 1;
	for (const [name, element] of [
		['html', document.documentElement],
		['body', document.body],
		...Array.from(document.querySelectorAll('main')).map((node) => [describe(node), node] as const)
	] as const) {
		if (overflows(element)) scrolling.push(`${name}: scrollWidth ${element.scrollWidth} > clientWidth ${element.clientWidth}`);
	}
	// Welche inneren Bereiche geprüft wurden (Etikett: Tag, im Blatt oder nicht); die Tests sehen so, dass sie erfasst sind.
	const areas: string[] = [];
	for (const element of document.querySelectorAll('*')) {
		if (!isVisible(element) || getComputedStyle(element).overflowX === 'visible') continue;
		areas.push(`${element.tagName.toLowerCase()}${element.parentElement?.closest('dialog') ? ' im Blatt' : ''}`);
		if (!overflows(element)) continue;
		scrolling.push(
			`${describe(element)} (overflow-x ${getComputedStyle(element).overflowX}): scrollWidth ${element.scrollWidth} > clientWidth ${element.clientWidth}`
		);
	}

	// 2. Bedienelemente: Höhe der Tippfläche. Bei Kästchen und Auswahlknöpfen zählt auch ihre Beschriftung mit,
	// denn ein Tipp darauf schaltet sie.
	const selector = [
		'a[href]',
		'button',
		'input:not([type="hidden"])',
		'select',
		'textarea',
		'summary',
		'[role="button"]',
		'[role="link"]',
		'[role="switch"]',
		'[role="tab"]',
		'[role="checkbox"]',
		'[role="radio"]',
		'[tabindex]:not([tabindex="-1"])'
	].join(', ');
	const small: string[] = [];
	let controls = 0;
	for (const element of document.querySelectorAll(selector)) {
		if (!isVisible(element)) continue;
		controls += 1;
		const labels = Array.from((element as HTMLInputElement).labels ?? []);
		const heights = [element, ...labels].filter((node) => isVisible(node)).map((node) => node.getBoundingClientRect().height);
		const height = Math.max(...heights);
		if (height < tap - 0.5) small.push(`${describe(element)}: ${Math.round(height * 10) / 10} px hoch`);
	}
	return { scrolling, small, controls, areas };
}

// Prüft die Prüfung: Eine Seite mit genau den Fehlern, die sie finden soll, und eine ohne.
test.describe('Die Prüfung erkennt Verstöße', () => {
	const broken = `<!doctype html><html lang="de"><title>t</title><body style="margin:0">
		<main><h1>Test</h1>
		<button style="height:20px">Klein</button>
		<a href="/x" style="display:inline-block;height:30px">Link</a>
		<label><input type="checkbox" style="width:16px;height:16px"> Kästchen mit kleiner Beschriftung</label>
		<button style="height:48px">Groß genug</button>
		<div style="width:900px;height:10px;background:#ccc"></div>
		<p style="color:#777;background:#888">Zu wenig Kontrast</p>
		<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></main></body></html>`;
	const sound = `<!doctype html><html lang="de"><title>t</title><body style="margin:0">
		<main><h1>Test</h1><button style="height:48px">Groß genug</button>
		<label style="display:block;height:48px"><input type="checkbox"> Kästchen</label></main></body></html>`;

	test('zu kleine Bedienelemente, seitliches Scrollen und axe-Verstöße', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(broken);
		const found = await page.evaluate(inspectPage, TAP);
		expect(found.small).toHaveLength(2);
		expect(found.small.join('\n')).toContain('Klein');
		expect(found.small.join('\n')).toContain('Link');
		expect(found.scrolling.length).toBeGreaterThan(0);
		const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
		expect(axe.violations.map(({ id }) => id)).toEqual(expect.arrayContaining(['image-alt', 'color-contrast']));
	});

	// Bereiche, die innen scrollen, merkt `scrollWidth` der Seite nicht: Ein Blatt (`dialog`) und die rechte Spalte
	// (`aside`) haben ihren eigenen Bildlauf, in dem etwas zu breit sein kann, ohne dass die Seite breiter wird.
	test('ein zu breiter Inhalt in einem Blatt oder in der rechten Spalte', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(`<!doctype html><html lang="de"><title>t</title><body style="margin:0">
			<main><h1>Test</h1></main>
			<dialog open style="position:fixed;inset:0;width:100%;margin:0;padding:0;overflow:hidden">
				<div style="max-height:300px;overflow-y:auto"><div style="width:700px;height:20px;background:#ccc">zu breit</div></div>
			</dialog>
			<aside style="width:200px;height:100px;overflow-y:auto"><div style="width:600px;height:20px;background:#ccc">zu breit</div></aside>
		</body></html>`);
		const found = await page.evaluate(inspectPage, TAP);
		const list = found.scrolling.join('\n');
		// Die Seite selbst scrollt nicht (das Blatt ist fest, die Spalte schneidet ab): Nur der Blick nach innen findet es.
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
		expect(found.scrolling).toHaveLength(2);
		expect(list).toMatch(/^div .*overflow-x auto/m);
		expect(list).toMatch(/^aside .*overflow-x auto/m);
		expect(found.areas).toEqual(expect.arrayContaining(['dialog', 'div im Blatt', 'aside']));
	});

	test('Text nur für Vorleseprogramme und abgeschnittene Ränder gelten nicht als Überlauf', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(`<!doctype html><html lang="de"><title>t</title><body style="margin:0">
			<main><h1>Test</h1>
			<p style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Ein sehr langer Text nur für Vorleseprogramme, der weit über seinen Kasten hinausreicht</p>
			</main></body></html>`);
		const found = await page.evaluate(inspectPage, TAP);
		expect(found.scrolling).toEqual([]);
	});

	test('eine Seite ohne Fehler besteht', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 640 });
		await page.setContent(sound);
		const found = await page.evaluate(inspectPage, TAP);
		expect(found).toMatchObject({ scrolling: [], small: [], controls: 2 });
		const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
		expect(axe.violations).toEqual([]);
	});
});

test.describe('Layout mit 100 Spielen', () => {
	test.beforeAll(seed);

	for (const scheme of SCHEMES) {
		test.describe(`${scheme === 'light' ? 'hell' : 'dunkel'}`, () => {
			test.use({ colorScheme: scheme, reducedMotion: 'reduce' });

			for (const width of WIDTHS) {
				for (const area of AREAS) {
					test(`${area.name} bei ${width} px`, async ({ page }) => {
						await signInAs(page.context(), fx.user);
						await page.setViewportSize({ width, height: HEIGHT[width] });
						await page.goto(area.path());
						await expect(area.ready(page).first()).toBeVisible();
						await page.waitForLoadState('networkidle');
						await page.evaluate(() => document.fonts.ready);

						const found = await page.evaluate(inspectPage, TAP);
						test.info().annotations.push({ type: 'geprüfte Bedienelemente', description: String(found.controls) });
						test.info().annotations.push({ type: 'geprüfte innere Bereiche', description: [...new Set(found.areas)].join(', ') });
						// Die Prüfung erreicht die inneren Bereiche der App: das Blatt (und sein Inhalt) und die rechte Spalte.
						if (area.sheet?.(width)) expect(found.areas, 'das Blatt ist erfasst').toContain('dialog');
						if (area.sheet?.(width)) expect(found.areas, 'sein Inhalt ist erfasst').toContain('div im Blatt');
						if (area.column && width >= 1100) expect(found.areas, 'die rechte Spalte ist erfasst').toContain('aside');
						expect(found.controls, 'es gibt Bedienelemente zu prüfen').toBeGreaterThan(0);
						expect(found.scrolling, 'kein seitliches Scrollen').toEqual([]);
						expect(found.small, `Bedienelemente mindestens ${TAP} px hoch`).toEqual([]);

						const axe = await new AxeBuilder({ page })
							.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
							.analyze();
						expect(
							axe.violations.map(
								({ id, help, nodes }) => `${id} (${help}): ${nodes.slice(0, 4).map((node) => node.target.join(' ')).join(' | ')}`
							),
							'keine Verstöße gegen WCAG 2.1 A und AA'
						).toEqual([]);

						const folder = process.env.LAYOUT_SCREENSHOTS;
						if (folder) {
							mkdirSync(folder, { recursive: true });
							const file = `${area.name.replace(/[^A-Za-zÄÖÜäöüß]+/g, '-')}-${width}-${scheme}.png`;
							await page.screenshot({ path: join(folder, file) });
						}
					});
				}
			}
		});
	}
});
