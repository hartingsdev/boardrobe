// Usage: node check.mjs [bars|text|marks|page|same]
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.cwd() + '/package.json')('playwright');
const file = new URL('../../accessibility-75.html', import.meta.url).href, dir = new URL('shots/', import.meta.url).pathname, only = process.argv.slice(2), want = (n) => !only.length || only.includes(n);
const b = await chromium.launch(); let bad = 0, n = 0; const fail = (at, m) => { bad++; console.log('FAIL', at, m); };
const watch = (p, at) => { p.on('console', (m) => ['error', 'warning'].includes(m.type()) && fail(at, m.text())); p.on('pageerror', (e) => fail(at, e.message)); p.on('request', (r) => !/^(file|data|about|blob):/.test(r.url()) && fail(at, r.url())); };
const parent = await b.newPage(); await parent.goto(file);
async function draft(point, v, view, lang, theme, [width, height]) {
	const at = [point, v, view, lang, theme, `${width}x${height}`].join(' '), html = await parent.evaluate(([id, v, view, lang, theme]) => { state.lang = lang; state.theme = theme; state[id].view = view; return source(POINTS.find((p) => p.id === id), v); }, [point, v, view, lang, theme]);
	const c = await b.newContext({ viewport: { width, height }, reducedMotion: 'reduce' }), p = await c.newPage(); watch(p, at); await p.setContent(html); await p.waitForSelector('#sections'); await p.evaluate(() => document.fonts.ready); n++;
	return { p, at, shot: (s = '') => p.screenshot({ path: `${dir}${at.replaceAll(' ', '-')}${s}.png` }), done: () => c.close() };
}
const V = ['today', 'A', 'B', 'C'], L = ['de', 'en'], T = ['light', 'dark'];
async function each(list, run) { const todo = [...list]; await Promise.all(Array.from({ length: 6 }, async () => { while (todo.length) await run(todo.shift()); })); }
const mix = (...lists) => lists.reduce((all, l) => all.flatMap((a) => l.map((x) => [...a, x])), [[]]);
const wide = (d) => d.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

if (want('same')) for (const size of [[390, 800], [320, 700], [700, 520], [1280, 800], [844, 390]]) for (const [point, view] of [['bars', 'games'], ['text', 'games'], ['text', 'access']]) { // normal window, normal text: nothing changes
	let first; for (const v of V) { const d = await draft(point, v, view, 'de', 'light', size); await d.p.evaluate(() => (document.documentElement.style.fontSize = '')); await d.p.waitForTimeout(150); const x = [await d.p.screenshot()]; await d.p.mouse.move(size[0] / 2, size[1] / 2); await d.p.mouse.wheel(0, 900); await d.p.waitForTimeout(250); x.push(await d.p.screenshot()); await d.done(); if (!first) first = x; else x.forEach((s, i) => s.equals(first[i]) || fail(d.at, `differs from today (${i ? 'scrolled' : 'top'})`)); } }

if (want('bars')) await each(mix([[640, 360], [320, 256]], V, L, T), async ([size, v, lang, theme]) => {
	const d = await draft('bars', v, 'games', lang, theme, size), { p, at } = d; const seen = []; let lost = 0, slider = false; if (theme === 'light') await d.shot('-top');
	const look = () => p.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(); let hit = 0; for (let i = 0; i < 25; i++) { const x = r.left + r.width * (.1 + .2 * (i % 5)), y = r.top + r.height * (.1 + .2 * Math.floor(i / 5)), o = document.elementFromPoint(x, y); if (o && (e.contains(o) || o.contains(e) && o.tagName === 'LABEL')) hit++; } return { body: e === document.body, tile: e.classList.contains('tile'), id: e.id || e.textContent.trim().slice(0, 25) || e.value || e.getAttribute('aria-label'), text: e.classList.contains('text') || e.classList.contains('slider'), hit, h: Math.round(r.height) }; });
	for (let i = 0; i < 24 && seen.length < 8; i++) { await p.keyboard.press('Tab'); await p.waitForTimeout(40); const s = await look(); if (s.body) lost++; if (s.text) slider = true; if (s.tile) seen.push(s); else if (v !== 'today' && !s.body && s.hit < 13 && s.id) fail(at, `${s.id} hidden ${s.hit}`); if (seen.length === 5 && lang === 'de') await d.shot('-tab'); }
	const least = Math.min(...seen.map((s) => s.hit)); if (lang === 'de' && theme === 'light') console.log(at, 'visible points of 25:', seen.map((s) => s.hit).join(' '), 'height', seen[0]?.h, 'lost', lost, 'switch', slider);
	if (v !== 'today') { if (least < (size[1] === 256 ? 15 : 20)) fail(at, `covered: ${least} of 25`); if (lost || !slider) fail(at, `focus lost ${lost}, switch ${slider}`);
		for (let i = 0; i < 16; i++) { await p.keyboard.press('Shift+Tab'); await p.waitForTimeout(30); const s = await look(); if (s.body) break; if (s.hit < 13) fail(at, `back: ${s.id} hidden ${s.hit}`); }
		// The switch keeps the focus while the wheel turns.
		await p.focus('.slider'); await p.mouse.move(100, 120); await p.mouse.wheel(0, 700); await p.waitForTimeout(150); if (!(await p.evaluate(() => document.activeElement.classList.contains('slider')))) fail(at, 'switch lost the focus on scrolling');
		await p.evaluate(() => document.activeElement.blur()); await p.mouse.wheel(0, 600); await p.waitForTimeout(150); if (theme === 'light' && lang === 'de') await d.shot('-down');
		const free = () => p.evaluate(() => { let c = 0; for (let y = 1; y < innerHeight; y += 2) if (!document.elementFromPoint(innerWidth / 2, y)?.closest('.page-bar,#sections')) c += 2; return c; });
		const down = await free(); await p.mouse.wheel(0, -120); await p.waitForTimeout(150); const up = await free(); if (theme === 'light' && lang === 'de') { await d.shot('-up'); console.log(at, `free: down ${down}, up ${up} of ${size[1]}`); }
		if (v === 'C' && !(up < down)) fail(at, 'bars do not return'); if (v !== 'A') { await p.locator('input[type=search]').click(); await p.keyboard.type('azul'); await p.waitForTimeout(100); if (await p.locator('.tile').count() !== 1) fail(at, 'search'); const s = await p.evaluate(() => document.querySelector('.tile').getBoundingClientRect().top < innerHeight); if (!s) fail(at, 'match not in view'); } }
	if (await wide(d) > 0) fail(at, 'sideways'); await d.done(); });

if (want('text')) await each(mix([[390, 700], [320, 640]], V, ['games', 'access'], L, T), async ([size, v, view, lang, theme]) => {
	const d = await draft('text', v, view, lang, theme, size), { p, at } = d; await p.waitForTimeout(150);
	const m = await p.evaluate(() => { const box = (e) => { const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(); return { l: q.left, r: q.right, t: q.top, b: q.bottom }; };
		const nav = document.getElementById('sections').getBoundingClientRect(), out = []; const shown = [...document.querySelectorAll('#sections .label')].filter((e) => getComputedStyle(e).position !== 'absolute');
		const labels = shown.map((e) => ({ name: e.textContent, ...box(e) })); labels.forEach((a, i) => { if (a.l < 0 || a.r > innerWidth || a.b > nav.bottom + .5 || a.t < nav.top) out.push(`${a.name} outside`); labels.slice(i + 1).forEach((q) => a.l < q.r + 2 && a.r > q.l - 2 && a.t < q.b - 4 && a.b > q.t + 4 && out.push(`${a.name} over ${q.name}`)); });
		document.querySelectorAll('#sections svg').forEach((s) => { const r = s.getBoundingClientRect(); if (r.top < nav.top || r.bottom > nav.bottom) out.push('icon cut'); shown.forEach((e) => { const q = box(e); if (r.left < q.r - 1 && r.right > q.l + 1 && r.top < q.b - 6 && r.bottom > q.t + 6) out.push(`icon over ${e.textContent}`); }); });
		document.querySelectorAll('.options label').forEach((e) => { const q = box(e), r = e.getBoundingClientRect(); if (q.l < r.left - .5 || q.r > r.right + .5 || q.t < r.top - 8 || q.b > r.bottom + 8) out.push(`choice ${e.textContent.trim()} wider by ${Math.round(q.r - q.l - r.width)}`); });
		return { out, h: nav.height, font: getComputedStyle(document.querySelector('#sections .label')).fontSize, choice: getComputedStyle(document.querySelector('.options label')).fontSize, side: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
	if (lang === 'de' && theme === 'light') console.log(at, `bar ${m.h}, label ${m.font}, choice ${m.choice}, sideways ${m.side}`, v === 'today' ? m.out.join('; ') : '');
	if (v !== 'today') { m.out.forEach((o) => fail(at, o)); if (m.side > 0) fail(at, `sideways ${m.side}`); }
	await d.shot(); if (view === 'games' && v !== 'today') { await p.locator('.tile').nth(3).focus(); await p.waitForTimeout(100); await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForTimeout(100); const end = await p.evaluate(() => [...document.querySelectorAll('.tile')].at(-1).getBoundingClientRect().bottom <= document.getElementById('sections').getBoundingClientRect().top); if (!end) fail(at, 'last game behind the bar');
		await p.locator('#sections a').nth(1).click(); await p.waitForTimeout(100); const o = await p.evaluate(() => document.querySelector('#sections [aria-current]').textContent.trim()); if (!/Tagebuch|Diary/.test(o)) fail(at, 'current'); if (lang === 'de' && theme === 'light') await d.shot('-second'); }
	await d.done(); });

if (want('marks')) await each(mix([[390, 700], [320, 640]], V, ['game', 'play'], L, T), async ([size, v, view, lang, theme]) => {
	const d = await draft('marks', v, view, lang, theme, size), { p, at } = d; await p.waitForTimeout(100); await d.shot();
	const marks = () => p.evaluate(() => [...document.querySelectorAll('form :is(label, legend)')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((s) => /\(|\*/.test(s))); const m = await marks();
	if (lang === 'de' && theme === 'light' && size[0] === 390) console.log(at, m.length, m.join(' | '));
	const need = { game: { de: ['Titel', 'Orte'], en: ['Title', 'Locations'] }, play: { de: ['Spiel', 'Datum'], en: ['Game', 'Date'] } }[view][lang];
	if (v === 'A' || v === 'C') { const w = v === 'C' ? '*' : lang === 'de' ? '(Pflichtfeld)' : '(required)'; if (m.join() !== need.map((x) => `${x} ${w}`).join()) fail(at, m.join()); }
	if (v === 'B') { const all = await p.evaluate(() => [...document.querySelectorAll('form :is(.field > label, legend)')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((s) => !/optional/.test(s))); if (lang === 'de' && theme === 'light' && size[0] === 390) console.log(at, 'without:', all.join(' | ')); if (m.some((s) => s.split('(optional)').length > 2)) fail(at, 'twice'); }
	if (await wide(d) > 0) fail(at, 'sideways');
	if (view === 'game') await p.locator('summary').first().click();
	await p.locator('form [type=submit]').click(); await p.waitForTimeout(150); const e = await p.locator('.error').first().textContent(); if (!/Titel|title|Spiel|game/.test(e)) fail(at, e); const f = await p.evaluate(() => document.activeElement.name); if (f !== (view === 'game' ? 'title' : 'gameId')) fail(at, `focus ${f}`); if (lang === 'de') await d.shot('-error');
	if (view === 'game') { await p.fill('[name=title]', 'Heat'); await p.locator('form [type=submit]').click(); } else { await p.selectOption('[name=gameId]', '2'); await p.locator('form [type=submit]').click(); } await p.waitForTimeout(150); if (!/Heat|Partie|Play logged/.test(await p.locator('.toast').first().textContent())) fail(at, 'not saved'); await d.done(); });

if (want('page')) for (const [width, height, theme] of [[390, 844, 'light'], [320, 568, 'dark'], [1600, 1000, 'light'], [1024, 768, 'dark'], [740, 360, 'light']]) { const at = `page ${width}x${height}`, c = await b.newContext({ viewport: { width, height }, colorScheme: theme, hasTouch: width < 800 }), p = await c.newPage(); watch(p, at); await p.goto(file); n++;
	for (const id of ['bars', 'text', 'marks']) { for (const button of await p.locator(`#${id} .tools button`).all()) { await button.click(); await p.locator(`#${id} .fit`).last().scrollIntoViewIfNeeded(); await p.waitForTimeout(250); const s = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (s > 0) fail(at, `sideways ${s}`); } await p.locator(`#${id} h2`).scrollIntoViewIfNeeded(); }
	await p.click('[data-lang-to=en]'); await p.click('[data-theme-to=dark]'); await p.locator('#bars .fit').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(500); const f = p.frameLocator('#bars .fit iframe').first(); if (await f.locator('h1').textContent() !== 'Games') fail(at, 'English'); if (await f.locator('html').getAttribute('data-theme') !== 'dark') fail(at, 'dark');
	await p.click('[data-lang-to=de]'); await p.click(`[data-theme-to=${theme}]`); await p.evaluate(() => scrollTo(0, 0)); for (let y = 0; y < 20000; y += 600) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(60); } await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(600); await p.screenshot({ path: `${dir}page-${width}.png`, fullPage: true });
	for (const [id, v] of [['bars', 'A'], ['text', 'A'], ['marks', 'C']]) { await p.click(`#${id} [data-open][data-variant=${v}]`); await p.waitForTimeout(400); const q = p.frameLocator('#big iframe'); if (!(await q.locator('#sections').count())) fail(at, `big ${id}`); await p.screenshot({ path: `${dir}big-${id}-${width}.png` }); await p.click('#big [data-variant=B]'); await p.waitForTimeout(200); await p.click('#big [data-close]'); if (await p.locator('#big').isVisible()) fail(at, 'stays open'); if (!(await p.evaluate(() => 'open' in document.activeElement.dataset))) fail(at, 'focus after closing'); }
	const small = await p.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.offsetParent && (e.offsetWidth < 44 || e.offsetHeight < 44)).map((e) => e.textContent)); if (small.length) fail(at, `small ${small}`); await c.close(); }
await b.close(); console.log(`${n} states, ${bad} problems`); process.exit(bad ? 1 : 0);
