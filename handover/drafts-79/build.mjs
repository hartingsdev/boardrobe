// Builds ../../accessibility-75.html from the components on `main`. Usage: node build.mjs <folder for the copy>
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const here = new URL('.', import.meta.url).pathname, repo = process.cwd(), modules = process.cwd() + '/node_modules';
const work = process.argv[2]; if (!work) throw new Error('Name a folder for the copy.');
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
execFileSync('tar', ['-x', '-C', work], { input: execFileSync('git', ['-C', repo, 'archive', 'main', 'src', 'package.json'], { maxBuffer: 1e9 }) });
symlinkSync(modules, work + '/node_modules'); cpSync(here + 'app', work + '/app', { recursive: true });

/* The few places the drafts need inside the components. Every one must be found, else `main` has changed. */
const patch = (file, ...pairs) => { let s = readFileSync(`${work}/src/${file}`, 'utf8'); for (const [a, b, times = 1] of pairs) { const n = s.split(a).length - 1; if (n !== times) throw new Error(`${file}: ${n} x ${a}`); s = s.replaceAll(a, b); } writeFileSync(`${work}/src/${file}`, s); };
const mark = "import Mark from '../../../app/Mark.svelte';";
patch('lib/games/Collection.svelte',
	// In a frame the observer would watch the window around it.
	['{ rootMargin: `-${bars + SLIM}px 0px 0px 0px` }', '{ root: document, rootMargin: `-${bars + SLIM}px 0px 0px 0px` }'],
	// Low windows: no second row of filters, so nothing takes over and nothing vanishes from under the focus.
	['let away = $state(false);', "let gone = $state(false);\n\tconst low = new MediaQuery('(max-width: 719px) and (max-height: 500px)');\n\tconst away = $derived(gone && !(low.current && window.DRAFT.point === 'bars' && window.DRAFT.variant !== 'today'));"],
	// Where the search stays and the matches begin below the window, they come up to it.
	['if (walls && walls.getBoundingClientRect().top < 0)', "const top = walls?.getBoundingClientRect().top ?? 0;\n\t\tif (walls && (top < 0 || (low.current && window.DRAFT.point === 'bars' && 'BC'.includes(window.DRAFT.variant) && top > innerHeight / 2)))"],
	['(away = !entry', '(gone = !entry'], ["import type { Snippet } from 'svelte';", "import type { Snippet } from 'svelte';\n\timport { MediaQuery } from 'svelte/reactivity';"]);
patch('lib/ui/AppShell.svelte', ['</svg>\n\t\t\t{label}', '</svg>\n\t\t\t<span class="label">{label}</span>']);
patch('lib/ui/Field.svelte', ["import type { Snippet } from 'svelte';", `import type { Snippet } from 'svelte';\n\t${mark}`], ['hint?: string;', 'hint?: string;\n\t\tneed?: boolean;'], ['let { label, hint,', 'let { label, need, hint,'], ['>{label}</label>', '>{label}<Mark {need} /></label>']);
patch('lib/ui/Segmented.svelte', ['<legend>{label}</legend>', '<legend>{label}{#if name}<Mark />{/if}</legend>'], ["<script lang=\"ts\" generics=\"T extends string | number\">", `<script lang="ts" generics="T extends string | number">\n\t${mark}`]);
const note = (key) => `{#if window.DRAFT.point === 'marks' && window.DRAFT.variant === 'C'}<p>{${key}}</p>{/if}\n\n\t`;
const field = "import Field from '#lib/ui/Field.svelte';", optional = '<span>{t.common.optional}</span></legend>';
const plain = "{#if window.DRAFT.point !== 'marks' || window.DRAFT.variant === 'today'}<span>{t.common.optional}</span>{:else}<Mark />{/if}</legend>";
patch('lib/games/GameForm.svelte', [field, `${field}\n\t${mark}`], ['<Field label={t.gameForm.title} ', `${note("window.DRAFT.lang === 'de' ? '* Titel und Ort reichen, den Rest kannst du später ergänzen.' : '* A title and a location are enough. You can add the rest later.'")}<Field need label={t.gameForm.title} `],
	['{t.gameForm.locations(locations.length)}</legend>', '{t.gameForm.locations(locations.length)}<Mark need /></legend>'], [optional, plain], ['<legend>{t.gameForm.feel}</legend>', '<legend>{t.gameForm.feel}<Mark /></legend>'],
	['?? colors[0]}</span></legend>', '?? colors[0]}</span><Mark /></legend>']);
patch('lib/games/PlayForm.svelte', [field, `${field}\n\t${mark}`], ['<Field label={t.playForm.game} ', `${note("window.DRAFT.lang === 'de' ? '* Spiel und Datum reichen.' : '* Game and date are enough.'")}<Field need label={t.playForm.game} `],
	['<Field label={t.playForm.date} ', '<Field need label={t.playForm.date} '], ['<Field label={t.playForm.place} ', '<Field need label={t.playForm.place} '], [optional, plain, 4]);
const theme = readFileSync(work + '/src/lib/ui/theme.css', 'utf8');
writeFileSync(work + '/src/lib/ui/theme.css', theme.replace(/@font-face \{[^}]*latin-ext[^}]*\}/g, '').replace(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\}\s*\}/, ":root[data-theme='dark'] { color-scheme: dark; $1 }\n:root[data-theme='light'] { color-scheme: light; }"));

const load = (name) => import(pathToFileURL(createRequire(modules + '/x.js').resolve(name)));
const { build } = await import(pathToFileURL(modules + '/vite/dist/node/index.js')), { svelte } = await load('@sveltejs/vite-plugin-svelte');
const stub = (name) => `${work}/app/stubs/${name}.js`;
const out = await build({ root: work, configFile: false, logLevel: 'warn', cacheDir: work + '/cache', plugins: [svelte({ configFile: false })],
	resolve: { preserveSymlinks: true, alias: [{ find: /^#lib\/(.*)\.js$/, replacement: work + '/src/lib/$1' }, { find: /^#lib\//, replacement: work + '/src/lib/' }, ...['state', 'navigation', 'forms', 'env'].map((n) => ({ find: `$app/${n}`, replacement: stub(n) }))], extensions: ['.ts', '.js', '.svelte.ts'] },
	build: { write: false, assetsInlineLimit: 1e8, cssCodeSplit: false, modulePreload: false, rollupOptions: { input: work + '/app/main.js', output: { format: 'iife' } } } });
const files = out.output, js = files.find((f) => f.type === 'chunk').code, css = String(files.find((f) => f.fileName.endsWith('.css')).source);
const safe = (s) => JSON.stringify(s).replaceAll('<', '\\u003c');
const read = (p) => readFileSync(here + p, 'utf8');
const vars = readFileSync(work + '/src/lib/ui/theme.css', 'utf8').replace(/@font-face \{[^}]*\}/g, '');
writeFileSync(here + '../../accessibility-75.html', `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Bedienbarkeit und Barrierefreiheit – Boardrobe #75</title><link rel="icon" href="data:,">
<style>${vars}${read('page.css')}</style></head><body>${read('page.html')}<script>const APP=${safe(js)},CSS=${safe(css)};const FONTS=CSS.match(/@font-face\\s*\\{[^}]*\\}/g).join('');document.head.append(Object.assign(document.createElement('style'),{textContent:FONTS}));
${read('page.js')}</script></body></html>`);
console.log(`js ${js.length}, css ${css.length}`);
