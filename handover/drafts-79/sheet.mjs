import { createRequire } from 'node:module'; import { rmSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.cwd() + '/package.json')('playwright');
const here = new URL('.', import.meta.url).pathname, [out, h, ...f] = process.argv.slice(2);
writeFileSync(here + 's.html', `<body style="margin:4px;display:flex;flex-wrap:wrap;gap:6px;background:#888">${f.map((x) => `<figure style="margin:0;font:11px sans-serif"><img src="shots/${x}.png" style="height:${h}px;display:block">${x}</figure>`).join('')}`);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1570, height: 500 } }); await p.goto('file://' + here + 's.html'); await p.screenshot({ path: out, fullPage: true }); await b.close(); rmSync(here + 's.html');
