// Draws the app's mark, three fanned-out posters on red, in the colours of the theme: as
// src/lib/assets/favicon.svg and as PNG into static/icons/. After changes to the colours:
// `node scripts/render-icons.ts`. Needs the test browser (`npm run test:e2e:setup`).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const path = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const theme = readFileSync(path('src/lib/ui/theme.css'), 'utf8');

const darkStart = theme.indexOf('@media (prefers-color-scheme: dark)');

function color(name: string, variant: 'light' | 'dark' = 'light'): string {
	const part = variant === 'light' ? theme.slice(0, darkStart) : theme.slice(darkStart);
	const value = new RegExp(`${name}:\\s*(#[0-9a-f]{6});`).exec(part)?.[1];
	if (!value) throw new Error(`${name} is missing in theme.css`);
	return value;
}

const card = (angle: number, fill: string) =>
	`<rect x="10.5" y="6.5" width="13" height="17.5" rx="1" fill="${fill}" transform="rotate(${angle} 16 30)"/>`;

// 32 x 32; the front poster shows a sun above a hill.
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
		// Android crops down to a circle 80% of the width.
		await render(`maskable-${size}`, size, tile(0, 0.8));
	}
	// iOS rounds the corners itself.
	await render('apple-touch-icon', 180, tile(0, 0.95));
} finally {
	await browser.close();
}
