import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { PALETTES, posterSvg, posterTheme, samplePoster } from '#lib/games/poster.js';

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
	['--on-brand', '--brand'],
	// Meldungen stehen umgekehrt: Schrift in der Farbe der Seite auf der Schriftfarbe.
	['--bg', '--ink']
];

test('die Farben sind die des Entwurfs (docs/design/plakat.html)', () => {
	expect(light).toMatchObject({
		'--bg': '#ffffff',
		'--surface': '#f0eff8',
		'--ink': '#1e1b3a',
		'--muted': '#5b5776',
		'--line': '#d9d6e8',
		'--line-control': '#827d9e',
		'--action': '#1e1b3a',
		'--on-action': '#ffffff',
		'--brand': '#d22b45',
		'--danger': '#b01b36'
	});
	expect(dark).toMatchObject({
		'--bg': '#1b1833',
		'--surface': '#29254a',
		'--ink': '#f4f2ff',
		'--muted': '#b9b3da',
		'--line': '#3d3865',
		'--line-control': '#8b85b5',
		'--action': '#ffd761',
		'--on-action': '#1e1b3a',
		'--brand': '#d22b45',
		'--danger': '#ff9dab'
	});
});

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

describe.each(PALETTES.map((palette, index) => [index + 1, palette] as const))('Spielseite im Farbsatz %i', (number) => {
	const scope = posterTheme({ id: 1, motif: null, color: number });

	test('ersetzt nur Variablen, die es im Theme gibt', () => {
		expect(Object.keys(scope).filter((name) => !(name in light))).toEqual([]);
	});

	test.each([...pairs.filter(([, background]) => background !== '--surface' && background !== '--brand')])(
		'%s auf %s erreicht 4,5:1, auch Fehler und Gefahr',
		(text, background) => {
			expect(contrast(scope[text], scope[background])).toBeGreaterThanOrEqual(4.5);
		}
	);

	test('Flächen von Knöpfen sind durchsichtig, ihr Rand hebt sich mit 3:1 ab', () => {
		expect(scope['--surface']).toBe('transparent');
		for (const line of ['--line-control', '--line-button']) {
			expect(contrast(scope[line], scope['--bg'])).toBeGreaterThanOrEqual(3);
		}
	});
});

test('die Maße des Rahmens stehen im Theme', () => {
	expect(light).toMatchObject({
		'--nav-height': '62px',
		'--page-width': '1320px',
		'--sheet-width': '500px',
		'--control': '48px',
		'--tap': '44px',
		'--r-image': '3px',
		'--r-card': '6px',
		'--r-control': '24px',
		'--r-sheet': '18px'
	});
});

test('die Schriften sind Caprasimo für Überschriften und Instrument Sans für alles andere', () => {
	expect(light['--font']).toMatch(/^'Instrument Sans Variable'/);
	expect(light['--font-display']).toMatch(/^'?Caprasimo'?/);
	for (const name of ['caprasimo-latin-400', 'caprasimo-latin-ext-400', 'instrument-sans-latin-wght', 'instrument-sans-latin-ext-wght']) {
		expect(themeCss).toContain(`files/${name}-normal.woff2`);
	}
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
			...['AppShell', 'Button', 'Field', 'Segmented', 'Toggle', 'Sheet', 'FullPage', 'Toast', 'EmptyState'].map(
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
	expect(used.filter((v) => !(v in light) && !source.includes(`style:${v}`))).toEqual([]);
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

test('die Fehlerseite ohne App trägt Farben, Schrift und ein Plakat der App', () => {
	const html = read('src/error.html');
	const [lightCss, darkCss] = html.split('@media (prefers-color-scheme: dark)');
	for (const name of ['--bg', '--ink', '--action', '--on-action']) {
		expect(variables(lightCss!)[name], name).toBe(light[name]);
		expect(variables(darkCss!)[name], `${name} dunkel`).toBe(dark[name]);
	}
	expect(html).toContain(posterSvg(samplePoster('globus')));
	// Beides liegt in static: Den Namen der gebauten Datei kennt diese Seite nicht.
	expect(html).toContain("url('/fonts/caprasimo.woff2')");
	const font = (path: string) => readFileSync(project + path).toString('base64');
	expect(font('static/fonts/caprasimo.woff2')).toBe(
		font('node_modules/@fontsource/caprasimo/files/caprasimo-latin-400-normal.woff2')
	);
});

test('der Rahmen kennt keine Symbole: Die App übergibt sie', () => {
	expect(read('src/lib/ui/AppShell.svelte')).not.toMatch(/\bd="/);
});

test('von den Schachteln, ihren Farben und der alten Schrift ist nichts übrig', () => {
	const files = readdirSync(`${project}src`, { recursive: true, encoding: 'utf8' });
	expect(files.filter((name) => /(?:Box|Shelf|Motif|DetailColumn)\.svelte$|motifs\.ts$|detail\.svelte\.ts$/.test(name))).toEqual([]);
	const old = files
		.filter((name) => /\.(css|svelte|ts|html)$/.test(name))
		.filter((name) => /--accent-|--on-accent-|archivo|regalbrett|--detail-width/i.test(read(`src/${name}`)));
	expect(old).toEqual([]);
});

test.each([
	['caprasimo', '@fontsource/caprasimo'],
	['instrument-sans', '@fontsource-variable/instrument-sans']
])('die Lizenz der Schrift %s wird unverändert ausgeliefert', (name, folder) => {
	expect(read(`static/licenses/${name}.txt`)).toBe(read(`node_modules/${folder}/LICENSE`));
});
