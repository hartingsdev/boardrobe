import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { PALETTES, posterSvg, posterTheme, samplePoster } from '#lib/games/poster.js';

const project = fileURLToPath(new URL('../../', import.meta.url));
const read = (path: string) => readFileSync(project + path, 'utf8');
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const themeCss = withoutComments(read('src/lib/ui/theme.css'));

/** Reads the variables from all blocks in `css`. */
function variables(css: string): Record<string, string> {
	return Object.fromEntries(
		[...css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()])
	);
}

const darkStart = themeCss.indexOf('@media (prefers-color-scheme: dark)');
const light = variables(themeCss.slice(0, darkStart));
const dark = { ...light, ...variables(themeCss.slice(darkStart)) };

function luminance(hex: string | undefined): number {
	if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a colour: ${hex}`);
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
	// Messages are the other way round: text in the colour of the page on the text colour.
	['--bg', '--ink']
];

test('the colours are those of the design (docs/design/poster.html)', () => {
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
	['light', light],
	['dark', dark]
])('theme %s', (_name, theme) => {
	test.each(pairs)('%s on %s reaches 4.5:1', (text, background) => {
		expect(contrast(theme[text], theme[background])).toBeGreaterThanOrEqual(4.5);
	});
});

test.each([
	['light', light],
	['dark', dark]
])('borders of fields and buttons reach 3:1 (%s)', (_name, theme) => {
	for (const background of ['--bg', '--surface']) {
		expect(contrast(theme['--line-control'], theme[background])).toBeGreaterThanOrEqual(3);
	}
});

describe.each(PALETTES.map((palette, index) => [index + 1, palette] as const))('game page in palette %i', (number) => {
	const scope = posterTheme({ id: 1, motif: null, color: number });

	test('only replaces variables that exist in the theme', () => {
		expect(Object.keys(scope).filter((name) => !(name in light))).toEqual([]);
	});

	test.each([...pairs.filter(([, background]) => background !== '--surface' && background !== '--brand')])(
		'%s on %s reaches 4.5:1, including errors and danger',
		(text, background) => {
			expect(contrast(scope[text], scope[background])).toBeGreaterThanOrEqual(4.5);
		}
	);

	test('surfaces of buttons are transparent, their border stands out with 3:1', () => {
		expect(scope['--surface']).toBe('transparent');
		for (const line of ['--line-control', '--line-button']) {
			expect(contrast(scope[line], scope['--bg'])).toBeGreaterThanOrEqual(3);
		}
	});
});

test('the dimensions of the frame are in the theme', () => {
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

test('the typefaces are Caprasimo for headings and Instrument Sans for everything else', () => {
	expect(light['--font']).toMatch(/^'Instrument Sans Variable'/);
	expect(light['--font-display']).toMatch(/^'?Caprasimo'?/);
	for (const name of ['caprasimo-latin-400', 'caprasimo-latin-ext-400', 'instrument-sans-latin-wght', 'instrument-sans-latin-ext-wght']) {
		expect(themeCss).toContain(`files/${name}-normal.woff2`);
	}
});

test('the theme follows the system setting', () => {
	expect(darkStart).toBeGreaterThan(0);
	expect(dark['--bg']).not.toBe(light['--bg']);
	expect(themeCss).toMatch(/color-scheme:\s*light dark/);
});

const uiFiles = readdirSync(`${project}src/lib/ui`, { recursive: true, encoding: 'utf8' }).filter(
	(name) => /\.(css|svelte|ts)$/.test(name) && name !== 'theme.css'
);

test('the components are complete', () => {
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

	test('names no colours', () => {
		expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i);
	});

	test('knows nothing about the app', () => {
		expect(source).not.toMatch(/\b(?:games?|plays?|locations?)\b/i);
		expect(source).not.toMatch(/#lib\/(?:games|server|shared)|\$app\//);
	});

	test('only uses variables that exist in the theme', () => {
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

test.each(pageFiles)('%s takes colours only from the theme', (name) => {
	const source = read(name);
	expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i);
	const used = [...source.matchAll(/var\((--[\w-]+)/g)].map(([, variable]) => variable!);
	expect(used.filter((v) => !(v in light) && !source.includes(`style:${v}`))).toEqual([]);
});

test('start screen and browser bar have the colours of the theme', () => {
	const manifest = JSON.parse(read('static/manifest.webmanifest'));
	expect(manifest).toMatchObject({
		name: 'Boardrobe',
		display: 'standalone',
		background_color: light['--bg'],
		theme_color: light['--bg']
	});
	const html = read('src/app.html');
	expect(html).toContain(`content="${light['--bg']}" media="(prefers-color-scheme: light)"`);
	expect(html).toContain(`content="${dark['--bg']}" media="(prefers-color-scheme: dark)"`);
});

test('the error page outside the app has the colours, typeface and a poster of the app', () => {
	const html = read('src/error.html');
	const [lightCss, darkCss] = html.split('@media (prefers-color-scheme: dark)');
	for (const name of ['--bg', '--ink', '--action', '--on-action']) {
		expect(variables(lightCss!)[name], name).toBe(light[name]);
		expect(variables(darkCss!)[name], `${name} dark`).toBe(dark[name]);
	}
	expect(html).toContain(posterSvg(samplePoster('globe')));
	// Both are in static: this page does not know the name of the built file.
	expect(html).toContain("url('/fonts/caprasimo.woff2')");
	const font = (path: string) => readFileSync(project + path).toString('base64');
	expect(font('static/fonts/caprasimo.woff2')).toBe(
		font('node_modules/@fontsource/caprasimo/files/caprasimo-latin-400-normal.woff2')
	);
});

test('the frame knows no icons: the app passes them in', () => {
	expect(read('src/lib/ui/AppShell.svelte')).not.toMatch(/\bd="/);
});

test('nothing is left of the boxes, their colours and the old typeface', () => {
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
])('the licence of the typeface %s is served unchanged', (name, folder) => {
	expect(read(`static/licenses/${name}.txt`)).toBe(read(`node_modules/${folder}/LICENSE`));
});
