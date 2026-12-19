import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const project = fileURLToPath(new URL('../../', import.meta.url));
const read = (path: string) => readFileSync(project + path, 'utf8');
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const themeCss = withoutComments(read('src/lib/ui/theme.css'));

/** Liest die Variablen aus allen Blöcken in `css`. */
function variables(css: string): Record<string, string> {
	return Object.fromEntries(
		[...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()])
	);
}

const darkStart = themeCss.indexOf('@media (prefers-color-scheme: dark)');
const light = variables(themeCss.slice(0, darkStart));
const dark = { ...light, ...variables(themeCss.slice(darkStart)) };

function luminance(hex: string | undefined): number {
	if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`keine Farbe: ${hex}`);
	const [r, g, b] = [1, 3, 5]
		.map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
		.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string | undefined, b: string | undefined): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi! + 0.05) / (lo! + 0.05);
}

const pairs: [string, string][] = [
	...['--ink', '--muted', '--action', '--danger'].flatMap((text): [string, string][] => [
		[text, '--bg'],
		[text, '--surface']
	]),
	['--on-action', '--action'],
	...[1, 2, 3, 4, 5, 6].map((n): [string, string] => [`--on-accent-${n}`, `--accent-${n}`])
];

describe.each([
	['hell', light],
	['dunkel', dark]
])('Theme %s', (_name, theme) => {
	test.each(pairs)('%s auf %s erreicht 4,5:1', (text, background) => {
		expect(contrast(theme[text], theme[background])).toBeGreaterThanOrEqual(4.5);
	});
});

test.each([
	['hell', light],
	['dunkel', dark]
])('Ränder von Feldern und Knöpfen erreichen 3:1 (%s)', (_name, theme) => {
	for (const background of ['--bg', '--surface']) {
		expect(contrast(theme['--line-control'], theme[background])).toBeGreaterThanOrEqual(3);
	}
});

describe.each([
	['hell', light],
	['dunkel', dark]
])('Schachteln %s', (_name, theme) => {
	const css = read('src/lib/games/Box.svelte');
	/** Die Farbvariablen, aus denen die Regel ihren Rahmen zeichnet. */
	const ring = (selector: string) => {
		const start = css.indexOf(`${selector} {`);
		const rule = css.slice(start, css.indexOf('}', start));
		return [...rule.matchAll(/(?:outline|border|box-shadow):[^;]*var\((--[\w-]+)\)/g)].map(([, v]) => v!);
	};
	const resolve = (variable: string, n: number) =>
		theme[variable === '--on-color' ? `--on-accent-${n}` : variable];

	test.each([1, 2, 3, 4, 5, 6])('Auswahl und Fokus heben sich von Farbe %i mit 3:1 ab', (n) => {
		for (const selector of ['.box[aria-current]::after', '.box:focus-visible']) {
			const colors = ring(selector);
			expect(colors.length).toBeGreaterThan(0);
			const best = Math.max(...colors.map((v) => contrast(resolve(v, n), theme[`--accent-${n}`])));
			expect(best, selector).toBeGreaterThanOrEqual(3);
		}
		expect(ring('.box:focus-visible')).not.toEqual(ring('.box[aria-current]::after'));
	});
});

test('die Maße des Rahmens stehen im Theme', () => {
	expect(light).toMatchObject({
		'--nav-width': '180px',
		'--nav-height': '58px',
		'--detail-width': '330px',
		'--sheet-width': '460px'
	});
});

test('das Theme folgt der Systemeinstellung', () => {
	expect(darkStart).toBeGreaterThan(0);
	expect(dark['--bg']).not.toBe(light['--bg']);
	expect(themeCss).toMatch(/color-scheme:\s*light dark/);
});

const uiFiles = readdirSync(`${project}src/lib/ui`, { recursive: true, encoding: 'utf8' }).filter(
	(name) => /\.(css|svelte|ts)$/.test(name) && name !== 'theme.css'
);

test('die Bausteine sind vollständig', () => {
	expect(uiFiles).toEqual(
		expect.arrayContaining([
			'base.css',
			...['AppShell', 'Button', 'Field', 'Segmented', 'Toggle', 'Sheet', 'Toast', 'EmptyState'].map(
				(name) => `${name}.svelte`
			)
		])
	);
});

describe.each(uiFiles)('src/lib/ui/%s', (name) => {
	const source = read(`src/lib/ui/${name}`);

	test('nennt keine Farben', () => {
		expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i);
	});

	test('weiß nichts von der App', () => {
		expect(source).not.toMatch(/spiel|partie|standort/i);
		expect(source).not.toMatch(/#lib\/(?:games|server)|\$app\//);
	});

	test('benutzt nur Variablen, die es im Theme gibt', () => {
		const own = Object.keys(variables(source));
		const used = [...source.matchAll(/var\((--[\w-]+)/g)].map(([, variable]) => variable!);
		const unknown = used.filter((v) => !(v in light) && !own.includes(v) && !source.includes(`style:${v}`));
		expect(unknown).toEqual([]);
	});
});

const pageFiles = ['src/lib/games', 'src/routes'].flatMap((folder) =>
	readdirSync(project + folder, { recursive: true, encoding: 'utf8' })
		.filter((name) => name.endsWith('.svelte'))
		.map((name) => `${folder}/${name}`)
);

test.each(pageFiles)('%s nimmt Farben nur aus dem Theme', (name) => {
	const source = read(name);
	expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i);
	const used = [...source.matchAll(/var\((--[\w-]+)/g)].map(([, variable]) => variable!);
	// `var(--accent-{n})` endet hier auf einen Strich; die Nummer kommt erst im Browser dazu.
	const known = (v: string) => (v.endsWith('-') ? `${v}1` in light : v in light);
	expect(used.filter((v) => !known(v) && !source.includes(`style:${v}`))).toEqual([]);
});

test('Startbildschirm und Browserleiste tragen die Farben des Themes', () => {
	const manifest = JSON.parse(read('static/manifest.webmanifest'));
	expect(manifest).toMatchObject({
		name: 'Brettspiele',
		display: 'standalone',
		background_color: light['--bg'],
		theme_color: light['--bg']
	});
	const html = read('src/app.html');
	expect(html).toContain(`content="${light['--bg']}" media="(prefers-color-scheme: light)"`);
	expect(html).toContain(`content="${dark['--bg']}" media="(prefers-color-scheme: dark)"`);
});

test('die Lizenz der Schrift wird unverändert ausgeliefert', () => {
	expect(read('static/licenses/archivo.txt')).toBe(
		read('node_modules/@fontsource-variable/archivo/LICENSE')
	);
});
