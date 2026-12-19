// Zeichnet das Zeichen der App, drei gestapelte Schachteln, in den Farben des Themes: als
// src/lib/assets/favicon.svg und als PNG nach static/icons/. Nach Änderungen an den Farben:
// `node scripts/render-icons.ts`. Braucht den Testbrowser (`npm run test:e2e:setup`).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const path = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const theme = readFileSync(path('src/lib/ui/theme.css'), 'utf8');

/** Der erste Treffer ist die helle Variante. */
function color(name: string): string {
	const value = new RegExp(`${name}:\\s*(#[0-9a-f]{6});`).exec(theme)?.[1];
	if (!value) throw new Error(`${name} fehlt in theme.css`);
	return value;
}

const box = (n: number, x: number, y: number, width: number, height: number) =>
	`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="1" fill="${color(`--accent-${n}`)}"/>` +
	`<rect x="${x + 3}" y="${y + height / 2 - 1}" width="${width / 2.5}" height="2" rx="1" fill="${color(`--on-accent-${n}`)}"/>`;

// 32 x 32, oben leicht, unten schwer
const mark = box(2, 6, 4, 18, 6) + box(1, 4, 11, 24, 7) + box(4, 3, 19, 26, 9);

const svg = (content: string, box = '0 0 32 32') =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${content}</svg>\n`;

const tile = (radius: number, scale: number) =>
	svg(
		`<rect width="32" height="32" rx="${radius}" fill="${color('--bg')}"/>` +
			`<g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${mark}</g>`
	);

writeFileSync(path('src/lib/assets/favicon.svg'), svg(mark));
mkdirSync(path('static/icons'), { recursive: true });

const browser = await chromium.launch();
try {
	const page = await browser.newPage();
	const render = async (name: string, size: number, source: string) => {
		await page.setViewportSize({ width: size, height: size });
		await page.setContent(`<style>body{margin:0}svg{display:block}</style>${source}`);
		await page.screenshot({ path: path(`static/icons/${name}.png`), omitBackground: true });
	};
	for (const size of [192, 512]) {
		await render(`icon-${size}`, size, tile(7, 0.75));
		// Android schneidet bis auf einen Kreis mit 80 % Durchmesser zu.
		await render(`maskable-${size}`, size, tile(0, 0.62));
	}
	// iOS rundet die Ecken selbst.
	await render('apple-touch-icon', 180, tile(0, 0.75));
} finally {
	await browser.close();
}
