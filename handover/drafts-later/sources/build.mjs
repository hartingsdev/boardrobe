// Puts the three drafts together: theme, fonts and poster drawings come straight from the repo (read only).
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const repo = process.cwd() + '/';
const here = new URL('.', import.meta.url).pathname;
const read = (p) => readFileSync(repo + p, 'utf8');
const own = (p) => readFileSync(here + p, 'utf8');
const b64 = (p) => readFileSync(repo + p).toString('base64');
const theme = read('src/lib/ui/theme.css');
const light = theme.match(/:root \{\n([\s\S]*?)\n\}/)[1];
const dark = theme.match(/dark\) \{\n\t:root \{\n([\s\S]*?)\n\t\}/)[1];
const face = (name, weight, file) =>
	`@font-face{font-family:'${name}';font-weight:${weight};src:url(data:font/woff2;base64,${b64(file)}) format('woff2')}`;
const css = [
	face('Caprasimo', '400', 'node_modules/@fontsource/caprasimo/files/caprasimo-latin-400-normal.woff2'),
	face('Instrument Sans Variable', '400 700', 'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2'),
	`:root{${light}}`,
	`@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${dark}}}`,
	`:root[data-theme=dark]{color-scheme:dark;${dark}}:root[data-theme=light]{color-scheme:light}`,
	own('shared.css')
].join('\n');
const plain = (p) =>
	stripTypeScriptTypes(read(p)).replace(/^import[\s\S]*?;\s*$/gm, '').replace(/^export (?=const|function)/gm, '');
const types = read('src/lib/games/types.ts');
const motifs = 'const MOTIFS = ' + types.match(/export const MOTIFS = (\[[\s\S]*?\])/)[1] + ';const textKey = (s) => s.normalize("NFKC").replace(/\\s+/gu, " ").trim().toLowerCase();';
const posters = `const Posters = (() => {${motifs}\n${plain('src/lib/games/scenes.ts')}\n${plain('src/lib/games/poster.ts')}\nreturn { posterSvg, posterStyle, headerStyle, samplePoster, featuredPosters }; })();`;
for (const [file, title] of [['calendar-29', 'Calendar, #29'], ['insights-40', 'Insights, #40'], ['game-night-41', 'Game night, #41']]) {
	const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Boardrobe drafts: ${title}</title><link rel="icon" href="data:,">
<style>${css}\n${own(file + '.css')}</style></head>
<body><header class="switch" id="switch"></header><p class="caption" id="caption"></p><div class="phone" id="phone"></div>
<script>${posters}\n${own('shared.js')}\n${own(file + '.js')}\nstart();</script></body></html>`;
	writeFileSync(`${here}../${file}.html`, html);
	console.log(file, Math.round(html.length / 1024) + ' KB');
}
