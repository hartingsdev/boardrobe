// Zeichnet das Zeichen der App, drei aufgefächerte Plakate auf Rot, in den Farben des Themes: als
// src/lib/assets/favicon.svg und als PNG nach static/icons/. Nach Änderungen an den Farben:
// `node scripts/render-icons.ts`. Braucht den Testbrowser (`npm run test:e2e:setup`).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const path = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const theme = readFileSync(path('src/lib/ui/theme.css'), 'utf8');

const darkStart = theme.indexOf('@media (prefers-color-scheme: dark)');

function color(name: string, variant: 'light' | 'dark' = 'light'): string {
	const part = variant === 'light' ? theme.slice(0, darkStart) : theme.slice(darkStart);
	const value = new RegExp(`${name}:\\s*(#[0-9a-f]{6});`).exec(part)?.[1];
	if (!value) throw new Error(`${name} fehlt in theme.css`);
	return value;
}

const card = (angle: number, fill: string) =>
	`<rect x="10.5" y="6.5" width="13" height="17.5" rx="1" fill="${fill}" transform="rotate(${angle} 16 30)"/>`;

// 32 x 32; das vorderste Plakat trägt eine Sonne über einem Hügel.
const mark =
	card(-21, color('--action', 'dark')) +
	card(0, color('--ink')) +
	'<g transform="rotate(21 16 30)">' +
	`<rect x="10.5" y="6.5" width="13" height="17.5" rx="1" fill="${color('--on-brand')}"/>` +
	`<circle cx="17" cy="12.5" r="2.8" fill="${color('--brand')}"/>` +
	`<path d="M10.5 20.5q6.5-5 13 0v2.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="${color('--ink')}"/></g>`;

const svg = (content: string, box = '0 0 32 32') =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${content}</svg>\n`;

const tile = (radius: number, scale: number) =>
	svg(
		`<rect width="32" height="32" rx="${radius}" fill="${color('--brand')}"/>` +
			`<g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${mark}</g>`
	);

writeFileSync(path('src/lib/assets/favicon.svg'), tile(7, 1));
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
		await render(`icon-${size}`, size, tile(7, 0.95));
		// Android schneidet bis auf einen Kreis mit 80 % Durchmesser zu.
		await render(`maskable-${size}`, size, tile(0, 0.8));
	}
	// iOS rundet die Ecken selbst.
	await render('apple-touch-icon', 180, tile(0, 0.95));
} finally {
	await browser.close();
}
