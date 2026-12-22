// Clicks through every variant at 320, 390 and 1280 px in light and dark.
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd() + '/package.json')('playwright');
const dir = new URL('..', import.meta.url).pathname, shots = new URL('shots/', import.meta.url).pathname;
const only = process.argv[2];
const browser = await chromium.launch();
let problems = 0, steps = 0;
const flows = {
	'calendar-29': {
		A: async (t) => { await t.shot('start'); await t.click('16 December, 1 play'); await t.see('Edit play'); await t.shot('one'); await t.click('Close'); await t.click('20 December, 3 plays'); await t.shot('day'); await t.tap('.dialog .row >> nth=1'); await t.see('Edit play'); await t.shot('edit'); await t.click('Back'); await t.see('Sun, 20 December'); await t.click('Close'); await t.click('12 December, 2 plays'); for (let i = 0; i < 2; i++) { await t.tap('.dialog .row >> nth=0'); await t.click('Delete'); await t.click('Yes, delete'); } await t.count('.layer', 0); await t.count('[data-key="2026-12-12"].played', 0); await t.click('18 December, 12 plays'); await t.shot('twelve'); await t.key('Escape'); await t.count('.layer', 0); },
		B: async (t) => { await t.click('20 December, 3 plays'); await t.shot('open'); await t.tap('.inline .row >> nth=1'); await t.see('Edit play'); await t.click('Close'); await t.click('16 December, 1 play'); await t.shot('one'); await t.click('16 December, 1 play'); await t.count('.inline', 0); await t.click('18 December, 12 plays'); await t.shot('twelve'); },
		C: async (t) => { await t.shot('start'); await t.click('20 December, 3 plays'); await t.shot('day'); await t.count('[data-key="month-2026-12"] .rows .row', 3); await t.click('Show all'); await t.count('[data-key="month-2026-12"] .rows .row', 21); await t.click('16 December, 1 play'); await t.see('Edit play'); }
	},
	'insights-40': {
		A: async (t) => { await t.shot('many'); for (let i = 0; i < 4; i++) { await t.tap(`.lists section:first-child .row >> nth=${i}`); if (!i) await t.shot('behind'); await t.click('Close'); } await t.tap('.lists section:first-child .row >> nth=0'); await t.tap('.sticky .button'); await t.shot('game'); await t.click('Back'); await t.click('Close'); await t.side(); await t.shot('few'); await t.count('.lists section:first-child .row', 0); },
		B: async (t) => { await t.shot('many'); await t.click('Next'); await t.shot('second'); await t.click('Previous'); await t.click('Previous'); await t.shot('last'); await t.tap('.tease .winner'); await t.shot('behind'); await t.click('Close'); await t.side(); await t.shot('few'); await t.count('.tease', 0); },
		C: async (t) => { await t.shot('many'); for (const n of ['Who wins', 'Long ago', 'One place', 'Same group']) await t.tap(`summary:has-text("${n}")`); await t.shot('open'); await t.scroll('.folds'); await t.shot('open2'); await t.tap('details .row >> nth=0'); await t.click('Close'); await t.side(); await t.shot('few'); }
	},
	'game-night-41': {
		A: async (t) => { await t.shot('before'); await t.click('Start a game night'); await t.shot('setup'); await t.tap('.tokens input'); await t.shot('list'); await t.type('Pau'); await t.shot('typed'); await t.key('Enter'); await t.see('Pau'); await t.click('Remove Pau, guest', 'Remove Pau'); await t.click('Elsewhere'); await t.click('Home'); await t.click('Start'); await t.shot('running'); await t.click('Log Codenames'); await t.shot('logged'); await t.click('Undo'); await t.count('.logit .n', 0); await t.click('Log Codenames'); await t.scroll('[data-key="tile-1"]'); await t.click('Log Azul'); await t.shot('tiles'); await t.scroll('[data-key="tile-7"]'); await t.shot('warning'); await t.tap('[data-key="tile-2"] .open'); await t.shot('game'); await t.tap('summary:has-text("Setup")'); await t.tap('summary:has-text("forget")'); await t.scroll('.page .folds'); await t.shot('help'); await t.click('Rules'); await t.click('Edit'); await t.shot('notes'); await t.click('Save'); await t.click('Back'); await t.tap('.evening'); await t.shot('evening'); await t.click('Who starts?'); await t.wait(1500); await t.shot('starter'); await t.click('Done'); await t.tap('.dialog .row >> nth=0'); await t.tap('.dialog .toggle >> nth=0'); await t.shot('details'); await t.click('Save'); await t.see('Mia won'); await t.click('End the evening'); await t.shot('end'); await t.select('#forgot', '9'); await t.see('Splendor'); await t.tap('.layer:not([inert]) .sticky .primary'); await t.see('Good night! 3 plays in the diary.'); await t.count('.evening', 0); await t.shot('after'); },
		B: async (t) => { await t.shot('before'); await t.click('Start'); await t.shot('empty'); await t.click('Pick a game'); await t.shot('pick'); await t.click('Log Qwixx'); await t.tap('[data-key="pick-2"] .row'); await t.shot('table'); await t.tap('summary:has-text("Setup")'); await t.shot('help'); await t.click('Played'); await t.shot('logged'); await t.click('Undo'); await t.see('Wingspan'); await t.click('Played'); await t.click('What shall we play?'); await t.shot('ask'); await t.click('Another one'); await t.shot('ask2'); await t.click('Let’s play this'); await t.click('Who starts?'); await t.wait(1500); await t.click('Draw again'); await t.wait(1500); await t.click('Done'); await t.click('Games'); await t.click('Tonight'); await t.click('Change'); await t.click('Remove Lea'); await t.click('Save'); await t.click('End'); await t.shot('end'); await t.tap('.sticky .primary'); await t.shot('after'); await t.click('Undo'); await t.see('Tonight'); },
		C: async (t) => { await t.scroll('.filters'); await t.shot('before'); await t.click('Game night'); await t.shot('on'); await t.click('Remove Tom'); await t.tap('.tokens input'); await t.tap('[role=option]:has-text("Sam")'); await t.tap('[data-key="tile-3"] .open'); await t.shot('game'); await t.click('Played'); await t.shot('logged'); await t.tap('.logged .toggle >> nth=0'); await t.click('Once more'); await t.click('Played'); await t.click('Undo'); await t.click('Back'); await t.scroll('.strip'); await t.shot('strip'); await t.tap('.strip'); await t.shot('evening'); await t.click('Close'); await t.click('Who starts?'); await t.wait(1500); await t.click('Done'); await t.click('Game night'); await t.shot('end'); await t.tap('.sticky .primary'); await t.see('Good night! 1 play in the diary.'); }
	}
};
for (const [file, variants] of Object.entries(flows)) {
	if (only && !file.includes(only)) continue;
	for (const width of [320, 390, 1280]) for (const scheme of ['light', 'dark']) for (const [variant, flow] of Object.entries(variants)) {
		const context = await browser.newContext({ viewport: { width, height: width === 320 ? 640 : width === 390 ? 844 : 960 }, colorScheme: scheme, hasTouch: width < 600 });
		const page = await context.newPage(), where = `${file} ${variant} ${width} ${scheme}`;
		const fail = (what) => { problems++; console.log(`FAIL ${where}: ${what}`); };
		page.on('console', (m) => m.type() === 'error' && fail(`console: ${m.text()}`));
		page.on('pageerror', (e) => fail(`error: ${e.message}`));
		page.on('request', (r) => !/^(file|data):/.test(r.url()) && fail(`request: ${r.url()}`));
		page.setDefaultTimeout(4000);
		const top = () => page.locator('.layer, .page').count().then((n) => (n ? page.locator('.layer:not([inert]), .page:not([inert]), .toast') : page.locator('#phone')));
		const audit = async () => {
			steps++;
			const bad = await page.evaluate(() => {
				const out = [];
				for (const el of [document.documentElement, document.body, ...document.querySelectorAll('.phone,.screen,.body,.page,.switch')]) if (el.scrollWidth > el.clientWidth + 1) out.push(`sideways: ${el.className || el.nodeName} ${el.scrollWidth} > ${el.clientWidth}`);
				const phone = document.querySelector('.phone').getBoundingClientRect();
				for (const el of document.querySelectorAll('#phone button, #phone input, #phone select')) {
					const r = el.getBoundingClientRect();
					if (!r.width || el.closest('[inert]')) continue;
					if (r.left < phone.left - 1 || r.right > phone.right + 1) out.push(`outside: ${el.textContent.trim().slice(0, 30)}`);
					if ((r.height < 43.5 || r.width < 43.5) && !el.classList.contains('day')) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${el.textContent.trim().slice(0, 30) || el.ariaLabel}`);
					if (el.matches('.button,.toggle,.nav button') && el.scrollWidth > el.clientWidth + 1) out.push(`cut off: ${el.textContent.trim()}`);
				}
				return [...new Set(out)];
			});
			for (const b of bad) fail(b);
		};
		const t = {
			click: async (name) => { const l = (await top()).getByRole('button', { name, exact: true }).or((await top()).getByRole('radio', { name, exact: true })).or((await top()).getByRole('switch', { name, exact: true })); const n = await l.count(); if (n === 0 && name.startsWith('Remove')) await (await top()).getByRole('button', { name: /^Remove Pau/ }).click(); else await l.last().click(); await audit(); },
			tap: async (s) => { await page.locator(s).last().click(); await audit(); },
			type: async (s) => { await page.keyboard.type(s); await audit(); }, key: async (k) => { await page.keyboard.press(k); await audit(); },
			see: (s) => page.locator('#phone').getByText(s).last().waitFor(), wait: (ms) => page.waitForTimeout(ms),
			count: async (s, n) => { const c = await page.locator(s).count(); if (c !== n) fail(`${s}: ${c} instead of ${n}`); },
			select: async (s, v) => { await page.locator(s).selectOption(v); await audit(); }, side: async () => { await page.locator('#switch .side').first().click(); await audit(); },
			scroll: (s) => page.locator(s).first().evaluate((e) => { const b = e.closest('.screen,.page,.body'); b.scrollTop += e.getBoundingClientRect().top - b.getBoundingClientRect().top - 120; }),
			shot: async (n) => { await page.waitForTimeout(380); await page.screenshot({ path: `${shots}${file}-${variant}-${n}-${width}-${scheme}.png` }); }
		};
		await page.goto(`file://${dir}${file}.html`);
		await page.locator(`#switch [data-do="variant|${variant}"]`).click();
		await page.evaluate(() => document.fonts.ready);
		if (!(await page.evaluate(() => document.fonts.check('16px Caprasimo') && [...document.fonts].every((f) => f.status === 'loaded')))) fail('fonts');
		await audit();
		try { await flow(t); } catch (e) { fail(`flow: ${e.message.split('\n').slice(0, 3).join(' ')}`); await page.screenshot({ path: `${shots}FAIL-${file}-${variant}-${width}-${scheme}.png` }); }
		await context.close();
	}
}
await browser.close();
console.log(`${steps} steps, ${problems} problems`);
process.exit(problems ? 1 : 0);
