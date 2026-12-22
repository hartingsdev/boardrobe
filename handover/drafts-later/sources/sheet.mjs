// Contact sheet of screenshots: node sheet.mjs <out> <file name part> ...
import { createRequire } from 'node:module';
import { readdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.cwd() + '/package.json')('playwright');
const dir = new URL('shots/', import.meta.url).pathname, [out, ...want] = process.argv.slice(2);
const files = want.flatMap((w) => readdirSync(dir).filter((f) => new RegExp(w).test(f)));
writeFileSync(dir + 'sheet.html', `<body style="margin:4px;display:flex;flex-wrap:wrap;gap:6px;background:#888;width:1560px">${files.map((f) => `<figure style="margin:0;font:11px sans-serif"><img src="${f}" style="height:660px;display:block">${f}</figure>`).join('')}`);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1570, height: 700 } });
await p.goto('file://' + dir + 'sheet.html'); await p.screenshot({ path: out, fullPage: true }); await b.close(); console.log(files.length);
