/* A tiny stand-in for the app: state, drawing, sheets, messages and the components the drafts share. */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });
const names = (list) => and.format(list);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (d) => d.split('-').map(Number);
const weekday = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
const shortDay = (d) => `${parts(d)[2]} ${MONTHS[parts(d)[1] - 1]}`;
const longDay = (d) => `${WEEKDAYS[weekday(d)]}, ${shortDay(d)}`;
const monthTitle = (d) => `${MONTHS[parts(d)[1] - 1]} ${parts(d)[0]}`;

const game = (id, title, motif, min, max, from, to, complexity, more = {}) => ({ id, title, motif, min, max, from, to, complexity, categories: [], tags: [], color: null, rules: '', setup: '', cheat: '', missing: '', ...more });
const freshGames = () => [
	game(1, 'Azul', 'tiles', 2, 4, 30, 45, 'Light', { rules: 'Rules', setup: 'Three players: seven factories, four tiles each. The last start player begins.', cheat: 'Whoever takes from the middle first gets the minus tile.\nScore a row only when it is full.\nBonus at the end: 2 per row, 7 per column, 10 per colour.' }),
	game(2, 'Wingspan', 'bird', 1, 5, 40, 70, 'Medium', { rules: 'Rules', setup: 'Five cards and five food each, then keep one for one. Tray with three birds.', cheat: 'Eggs: any nest with room, not only the new bird.\nPink powers count once between your turns.', missing: 'One food die is missing' }),
	game(3, 'Codenames', 'agents', 2, 8, 15, 20, 'Light', { rules: 'Rules', setup: 'Five by five words. The starting team has nine.', cheat: 'You may guess one more than the number.' }),
	game(4, 'Carcassonne', 'castle', 2, 5, 35, 45, 'Light', { rules: 'Rules', setup: 'Start tile in the middle, eight meeples each, one on the score track.', cheat: 'Farmers stay down until the end.' }),
	game(5, 'Terraforming Mars', 'mars', 1, 5, 120, 150, 'Heavy', { rules: 'Rules', setup: 'Two corporations and ten project cards each.', cheat: 'Three awards and three milestones in all, not per person.' }),
	game(6, 'The Crew', 'planet', 2, 5, 20, 20, 'Light', { together: true, setup: 'Four rockets go into the deck.' }),
	game(7, 'Ticket to Ride', 'train', 2, 5, 45, 60, 'Light', { rules: 'Rules', setup: '45 trains each, three tickets, keep at least two.', missing: 'Two blue trains are missing' }),
	game(8, 'Catan', 'island', 3, 4, 60, 90, 'Medium', { rules: 'Rules', setup: 'Desert in the middle, numbers in a spiral.', cheat: 'On a 7, eight cards or more: give away half.' }),
	game(9, 'Splendor', 'gem', 2, 4, 30, 30, 'Light', { setup: 'Three players: five gems per colour, four nobles.' }),
	game(10, 'Pandemic', 'globe', 2, 4, 45, 45, 'Medium', { together: true, rules: 'Rules' }),
	game(11, 'Qwixx', 'dice', 2, 5, 15, 15, 'Light', { cheat: 'Lock a colour only with five crosses in it.' }),
	game(12, 'Just One', 'pencil', 3, 7, 20, 20, 'Light', { together: true }),
	game(13, 'Scythe', 'factory', 1, 5, 115, 115, 'Heavy', { rules: 'Rules' }),
	game(14, 'Everdell', 'tree', 1, 4, 40, 80, 'Medium'),
	game(15, 'Camel Up', 'pyramid', 3, 8, 30, 45, 'Light')
];
const PEOPLE = ['Mia', 'Tom', 'Lea', 'Sam', 'Nora', 'Jonas'];

let app, def = {}, lastId = 0, toastTimer;
const G = (id) => app.games.find((g) => g.id === Number(id));
const P = (id) => app.plays.find((p) => p.id === Number(id));
/** play(game, day, place, people, winners or true/false for games played together) */
const play = (g, day, loc, who, won, more = {}) => ({ id: ++lastId, g, day, loc, who: who.split(' ').filter(Boolean), won: Array.isArray(won) ? won : typeof won === 'string' ? won.split(' ').filter(Boolean) : won ?? [], outcome: '', note: '', ...more });
const sorted = (plays) => [...plays].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.id - a.id));

/* Drawing */
const ICONS = {
	close: 'M6 6l12 12M18 6L6 18', back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', next: 'M9 6l6 6-6 6', up: 'M6 15l6-6 6 6',
	search: 'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0zM15.5 15.5L20 20', warn: 'M12 4L2.800 20h18.400zM12 10v4.500M12 17.300h.01',
	check: 'M5 12.500l4.500 4.500L19 7.500',
	games: 'M5.5 4h4A1.5 1.5 0 0 1 11 5.5v13A1.5 1.5 0 0 1 9.5 20h-4A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4zM15.5 4h3A1.5 1.5 0 0 1 20 5.5v6a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 15.5 4zM14 17h6',
	diary: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4',
	stats: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5c0 3 1.5 4.5 3.8 4.8M16 6h3.5c0 3-1.5 4.5-3.8 4.8M12 13v4M8.5 20h7',
	more: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0zM4.5 20c.4-4 3.5-6 7.5-6s7.1 2 7.5 6',
	tonight: 'M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z'
};
const icon = (name, size = 24) => `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const svgs = new Map();
function poster(g, fill = false) {
	if (!svgs.has(g.id)) svgs.set(g.id, Posters.posterSvg(g));
	return `<span class="poster${fill ? ' fill' : ''}" data-key="poster-${g.id}" data-still>${svgs.get(g.id)}</span>`;
}
const does = (action, ...args) => `data-do="${esc([action, ...args].join('|'))}"`;
const button = (label, action, variant = '', attrs = '') => `<button type="button" class="button gives ${variant}" ${does(...[action].flat())} ${attrs}>${label}</button>`;
const toggle = (label, on, action) => `<button type="button" class="toggle gives" aria-pressed="${!!on}" ${does(...[action].flat())}>${esc(label)}</button>`;
const segmented = (label, options, value, action, plain = false) => `<fieldset><legend>${label}</legend><div class="seg ${plain ? 'plain' : ''}" style="--n:${options.length > 5 ? 4 : options.length}" role="radiogroup" aria-label="${label}">${options.map(([v, text]) => `<button type="button" role="radio" class="gives${String(text).length <= 2 ? ' short' : ''}" aria-checked="${v === value}" ${does(action, v)}>${text}</button>`).join('')}</div></fieldset>`;
const row = (g, lines, action, title = g.title) => `<button type="button" class="row" ${does(...[action].flat())}><span class="pic">${poster(g)}</span><span class="text"><b>${esc(title)}</b>${lines.filter(Boolean).join('')}</span></button>`;
const line = (text, strong = false) => (text ? `<span${strong ? ' class="strong"' : ''}>${esc(text)}</span>` : '');
const warning = (g) => (g.missing ? `<span class="warn">${icon('warn', 18)}<span>${esc(g.missing)}</span></span>` : '');
const resultText = (p) => (p.won === true ? 'Won together' : p.won === false ? 'Lost together' : p.won.length ? `${names(p.won)} won` : '');
/** A play as in the diary. `day: false` where the day already stands above. */
const playRow = (p, action, { day = true } = {}) => row(G(p.g), [line(day ? `${longDay(p.day)}${p.day.slice(0, 4) === app.today.slice(0, 4) ? '' : ` ${p.day.slice(0, 4)}`}${p.loc ? `, ${p.loc}` : ''}` : p.loc), p.who.length ? line(`with ${p.who.join(', ')}`) : '', line(resultText(p), true), line(p.outcome, true), line(p.note)], action);
const rowsOf = (items) => `<ul class="rows">${items.map((html) => `<li>${html}</li>`).join('')}</ul>`;
const pageBar = (title, { action = '', below = '' } = {}) => `<header class="bar"><div class="line"><h1>${title}</h1>${action}</div>${below ? `<div class="below">${below}</div>` : ''}</header>`;
const facts = (g) => `${g.min}–${g.max}\u00a0players, ${g.from === g.to ? g.to : `${g.from}–${g.to}`}\u00a0min`;
const fold = (id, title, fact, content) => content ? `<details class="fold" data-key="fold-${id}" ${app.folds[id] ? 'open' : ''}><summary ${does('fold', id)}><h3>${title}</h3><span class="fact">${esc(fact)}</span></summary><div class="content">${content}</div></details>` : `<div class="fold shut"><h3>${title}</h3><span class="fact">${esc(fact)}</span></div>`;

/* The players field: chips above, a field that suggests, as in TokenField.svelte */
const field = (id, value = []) => (app.fields[id] ??= { value, text: '', open: false, active: -1, guests: {} });
function found(f) {
	const text = f.text.trim().toLowerCase();
	const list = PEOPLE.filter((n) => !f.value.includes(n) && n.toLowerCase().includes(text)).map((entry) => ({ entry, label: entry }));
	if (text && ![...PEOPLE, ...f.value].some((n) => n.toLowerCase() === text)) {
		const entry = f.text.trim();
		list.push({ entry, label: `Add “${entry}” as a guest`, note: 'guest' }, { entry, label: `Add “${entry}” to People`, note: 'new' });
	}
	return list;
}
function peopleField(id, label, hint = 'Choose people or type any name.') {
	const f = field(id), list = f.open ? found(f) : [];
	return `<div class="tokens field" data-tokens="${id}"><label for="f-${id}">${label}</label>${hint ? `<p class="hint">${hint}</p>` : ''}
	${f.value.length ? `<ul class="set" aria-label="Chosen">${f.value.map((n) => `<li data-key="chip-${esc(n)}"><button type="button" class="chip" aria-label="Remove ${esc(n)}" ${does('untoken', id, n)}><span>${esc(n)}${f.guests[n] ? ` <small>${f.guests[n]}</small>` : ''}</span>${icon('close', 16)}</button></li>`).join('')}</ul>` : ''}
	<div class="box"><input id="f-${id}" data-token="${id}" role="combobox" autocomplete="off" aria-expanded="${list.length > 0}" aria-controls="l-${id}" value="${esc(f.text)}">
	${list.length ? `<ul class="list" id="l-${id}" role="listbox" aria-label="Suggestions">${list.map((s, i) => `<li role="option" aria-selected="${i === f.active}" ${does('token', id, i)}>${esc(s.label)}</li>`).join('')}</ul>` : `<ul id="l-${id}" role="listbox" hidden></ul>`}</div></div>`;
}
function takeToken(id, i) {
	const f = field(id), s = found(f)[i] ?? (f.text.trim() ? { entry: f.text.trim(), note: 'guest' } : null);
	if (!s) return;
	if (!f.value.includes(s.entry)) f.value.push(s.entry);
	if (s.note) f.guests[s.entry] = s.note;
	f.text = ''; f.active = -1;
	changedField(id);
}
let changedField = () => {};

/* Layers: sheets and the page of a game */
function open(name, args = {}, people) { const key = `layer-${++lastId}`; if (people) field(key, [...people]); app.layers.push({ key, name, opener: document.activeElement, ...args }); draw(); focusTop(); }
function focusTop() { const top = app.layers.at(-1); if (top) $(`[data-key="${top.key}"] [data-first]`)?.focus({ preventScroll: true }); }
function close(times = 1) { let gone; while (times--) gone = app.layers.pop() ?? gone; draw(); if (gone?.opener?.isConnected) gone.opener.focus({ preventScroll: true }); else focusTop(); }
function toast(text, undo) { app.toast = { key: `toast-${++lastId}`, text, undo }; clearTimeout(toastTimer); toastTimer = setTimeout(() => { app.toast = null; draw(); }, undo ? 8000 : 5000); draw(); }
const top_ = () => app.layers.at(-1);

function layerHtml(layer, isTop) {
	const d = def[layer.name](layer), off = isTop ? '' : 'inert';
	if (d.page) return `<article class="page" role="dialog" aria-modal="true" aria-label="${esc(d.title)}" data-key="${layer.key}" style="${d.theme}" ${off}><div class="top"><button type="button" class="back" data-first aria-label="Back" ${does('close')}>${icon('back')}</button></div>${d.page}</article>`;
	return `<div class="layer" data-key="${layer.key}" ${off} data-backdrop><div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(d.title)}"><header class="${d.theme ? 'themed' : ''}" style="${d.theme ?? ''}">${d.back ? `<button type="button" class="back" data-first aria-label="Back" ${does('close')}>${icon('back')}</button>` : ''}<h2>${esc(d.title)}</h2><button type="button" class="close" ${d.back ? '' : 'data-first'} aria-label="Close" ${does(d.back ? 'closeAll' : 'close')}>${icon('close')}</button></header><div class="body">${d.body}</div></div></div>`;
}
const NAV = [['games', 'Games'], ['diary', 'Diary'], ['stats', 'Stats'], ['more', 'My stuff']];
let config = { variants: [], pages: {}, nav: () => NAV, extra: () => '', states: null };
function draw() {
	const { layers, toast: t } = app, page = config.pages[app.page] ?? pages[app.page], isTop = (i) => i === layers.length - 1;
	const html = `<main class="screen" data-key="page-${app.page}" ${layers.length ? 'inert' : ''}>${page()}</main>${config.extra(layers.length > 0)}
	<nav class="nav" data-key="nav" aria-label="Sections" ${layers.length ? 'inert' : ''}>${config.nav().map(([id, label]) => `<button type="button" data-key="nav-${id}" ${does('go', id)} ${app.page === id ? 'aria-current="page"' : ''}>${icon(id)}${label}</button>`).join('')}</nav>
	${layers.map((l, i) => layerHtml(l, isTop(i))).join('')}
	<div class="toast-place ${layers.length ? (def[layers.at(-1).name](layers.at(-1)).page ? 'edge' : 'top') : ''}" data-key="toasts" role="status">${t ? `<div class="toast" data-key="${t.key}"><p>${esc(t.text)}</p>${t.undo ? `<button type="button" class="undo" ${does('undo')}>Undo</button>` : ''}<button type="button" aria-label="Dismiss message" ${does('dismiss')}>${icon('close', 20)}</button></div>` : ''}</div>`;
	const next = document.createElement('div');
	next.innerHTML = html;
	children($('#phone'), next);
	$('#switch').innerHTML = config.variants.map(([id, name]) => `<button type="button" class="v" aria-pressed="${app.variant === id}" data-do="variant|${id}"><b>${id}</b> ${name}</button>`).join('') +
		(config.states ? `<button type="button" class="side" data-do="state">${config.states[app.data][0]}</button>` : '') +
		`<button type="button" class="side" data-do="theme" aria-label="Light or dark">${isDark() ? 'Light' : 'Dark'}</button>`;
	$('#caption').textContent = config.variants.find(([id]) => id === app.variant)[2];
}
/* Changes only what differs, so that focus, scrolling and motion stay. */
function children(from, to) {
	const old = [...from.childNodes], keyed = new Map(old.filter((n) => n.dataset?.key).map((n) => [n.dataset.key, n]));
	const free = old.filter((n) => !n.dataset?.key), used = new Set();
	let at = from.firstChild;
	for (const want of [...to.childNodes]) {
		const key = want.dataset?.key;
		let have = key ? keyed.get(key) : free.find((n) => !used.has(n) && n.nodeName === want.nodeName);
		if (have && !used.has(have) && have.nodeName === want.nodeName) { used.add(have); same(have, want); }
		else { have = want; used.add(have); }
		if (have !== at) from.insertBefore(have, at); else at = at.nextSibling;
	}
	for (const n of old) if (!used.has(n)) n.remove();
}
function same(from, to) {
	if (from.nodeType === 3) { if (from.data !== to.data) from.data = to.data; return; }
	if (from.nodeType !== 1 || ('still' in from.dataset && from.dataset.key === to.dataset.key)) return;
	for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
	for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
	children(from, to);
	if (from.nodeName === 'INPUT') { const v = to.getAttribute('value') ?? ''; if (from.value !== v) from.value = v; }
	if (from.nodeName === 'TEXTAREA' && from.value !== to.value) from.value = to.value;
	if (from.nodeName === 'SELECT') from.value = to.value;
}

/* Pages as they are today */
const wins = (plays) => { const n = new Map(); for (const p of plays) if (Array.isArray(p.won)) for (const w of p.won) n.set(w, (n.get(w) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
const played = () => { const n = new Map(); for (const p of app.plays) n.set(p.g, (n.get(p.g) ?? 0) + 1); return [...n].map(([g, c]) => ({ g: G(g), c })).sort((a, b) => b.c - a.c || a.g.title.localeCompare(b.g.title)); };
const askCard = () => `<button type="button" class="ask gives wide" ${does('ask')}><span aria-hidden="true">${[4, 1, 2].map((id) => `<span class="card" data-key="fan-${id}">${poster(G(id))}</span>`).join('')}</span><b>What shall we play?</b></button>`;
const searchField = () => `${icon('search')}<input type="search" aria-label="Search games" placeholder="Search" autocomplete="off" data-set="search" value="${esc(app.search)}">`;
const addGame = () => `<button type="button" class="add" aria-label="Add game" ${does('outside', 'Adding a game')}>${icon('plus', 22)}</button>`;
const PLAYER_OPTIONS = [[0, 'Any'], ...[1, 2, 3, 4, 5, 6, 7].map((n) => [n, n])];
const TIME_OPTIONS = [[0, 'Any'], [30, '30 min'], [60, '1 hr'], [120, '2 hrs']];
const fits = (g, players, minutes) => (!players || (g.min <= players && g.max >= players)) && (!minutes || g.to <= minutes);
function wall(tile = tileHtml, players = app.players) {
	const list = app.games.filter((g) => fits(g, players, app.minutes) && g.title.toLowerCase().includes(app.search.trim().toLowerCase()));
	const shelves = [['Up to 30 min', (g) => g.to <= 30], ['Up to 1 hr', (g) => g.to > 30 && g.to <= 60], ['Longer', (g) => g.to > 60]].map(([t, f]) => [t, list.filter(f)]).filter(([, l]) => l.length);
	return `<div class="walls">${shelves.map(([t, l]) => `<section data-key="shelf-${t}"><header class="wallhead"><h2>${t}</h2><span>${count(l.length, 'game')}</span></header><div class="wall">${l.map((g) => `<div class="tile" data-key="tile-${g.id}">${tile(g)}</div>`).join('')}</div></section>`).join('') || `<div class="empty"><div class="pic">${poster(G(6))}</div><div><h2>No game fits</h2><p>Change the players, time or search.</p></div></div>`}</div>`;
}
const tileHtml = (g) => `<button type="button" class="open" ${does('game', g.id)}><span class="pic">${poster(g)}</span><b>${esc(g.title)}</b><span class="facts">${facts(g)}</span>${warning(g)}</button>`;
const filters = () => `<div class="filters">${segmented('How many players?', PLAYER_OPTIONS, app.players, 'players', true)}${segmented('How much time do you have?', TIME_OPTIONS, app.minutes, 'minutes')}</div>`;
function calendar(month, cell, after = () => '') {
	const [y, m] = parts(month), blanks = weekday(`${month}-01`), length = new Date(Date.UTC(y, m, 0)).getUTCDate();
	let html = WEEKDAYS.map((n) => `<span class="name">${n}</span>`).join('') + '<span></span>'.repeat(blanks);
	let week = [];
	for (let i = 1; i <= length; i++) {
		const day = `${month}-${String(i).padStart(2, '0')}`;
		week.push(day);
		html += cell(day, i);
		if ((blanks + i) % 7 === 0 || i === length) {
			if (i === length) html += '<span></span>'.repeat((7 - ((blanks + i) % 7)) % 7);
			html += after(week); week = [];
		}
	}
	return `<div class="calendar">${html}</div>`;
}
const onDay = (day) => sorted(app.plays.filter((p) => p.day === day));
const plainDay = (day, i) => { const p = onDay(day)[0]; return `<span class="day${p ? ' played' : ''}${day === app.today ? ' today' : ''}" data-key="${day}">${p ? `<span class="pic">${poster(G(p.g), true)}</span>` : i}</span>`; };
const months = () => [...new Set(sorted(app.plays).map((p) => p.day.slice(0, 7)))];
const inMonth = (month) => sorted(app.plays.filter((p) => p.day.startsWith(month)));
function diaryPage(cell = plainDay, after, list) {
	return pageBar('Diary', { action: button('Log a play', 'log', 'primary') }) + `<div class="months">${months().slice(0, 3).map((month) => { const plays = inMonth(month); return `<section data-key="month-${month}"><h2>${monthTitle(month)}</h2><p class="count">${count(plays.length, 'play')}</p>${calendar(month, cell, after)}${list?.(month, plays) ?? rowsOf(plays.map((p) => playRow(p, ['play', p.id])))}</section>`; }).join('')}</div>`;
}
function rankList(rows) {
	const [first, ...rest] = rows;
	if (!first) return '';
	const rank = (c) => rows.findIndex((r) => r.c === c) + 1;
	return `<div><button type="button" class="winner gives wide" style="${Posters.posterStyle(first.g)}" ${does('game', first.g.id)}>${poster(first.g)}<span class="text"><span>Rank 1</span><b>${esc(first.g.title)}</b><span>${count(first.c, 'play')}</span></span></button><ul class="rows">${rest.map((r) => `<li><span class="rank">${rank(r.c)}.</span>${row(r.g, [line(count(r.c, 'play')), `<span class="bargraph"><i style="width:${(r.c / first.c) * 100}%"></i></span>`], ['game', r.g.id])}</li>`).join('')}</ul></div>`;
}
const statsPage = (before = '') => pageBar('Stats') + `<div class="lists">${before}<section><h2>Most played</h2>${rankList(played().slice(0, 5))}</section>${wins(app.plays).length ? `<section><h2>Who won</h2><ul class="wins">${wins(app.plays).map(([n, c]) => `<li><span>${esc(n)}</span><b>${c} of ${app.plays.filter((p) => p.who.includes(n) && Array.isArray(p.won) && p.won.length).length}</b></li>`).join('')}</ul></section>` : ''}</div>`;
const pages = {
	games: () => pageBar('Games', { action: addGame(), below: searchField() }) + `<div class="start">${askCard()}${filters()}</div>${wall()}`,
	diary: () => diaryPage(), stats: () => statsPage(),
	more: () => pageBar('My stuff') + `<div class="empty"><div class="pic">${poster(G(11))}</div><p>Not part of this draft.</p></div>`
};

/* Sheets as they are today */
def.play = (l) => {
	const p = l.draft, g = G(p.g), id = l.key;
	return {
		title: l.id ? 'Edit play' : 'Log a play', theme: Posters.headerStyle(g), back: l.back,
		body: `<div class="stack"><div class="field"><label for="pg">Game</label><select id="pg" data-set="play.g">${app.games.map((x) => `<option value="${x.id}" ${x.id === p.g ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div>
		<div class="field"><label for="pd">Date</label><input id="pd" type="date" data-set="play.day" max="${app.today}" value="${p.day}"></div>
		<div class="field"><label for="pl">Location</label><select id="pl" data-set="play.loc">${[...new Set(['Home', 'Cabin', 'At Lea’s', p.loc].filter(Boolean)), ''].map((x) => `<option value="${esc(x)}" ${x === p.loc ? 'selected' : ''}>${esc(x || 'No location')}</option>`).join('')}</select></div>
		${peopleField(id, 'Who played? <span class="optional">(optional)</span>')}
		${g.together ? `<fieldset><legend>Did you win? <span>(optional)</span></legend><div class="chips">${toggle('Yes', p.won === true, ['won', 'yes'])}${toggle('No', p.won === false, ['won', 'no'])}</div></fieldset>` : field(id).value.length ? `<fieldset><legend>Who won? <span>(optional)</span></legend><div class="chips">${field(id).value.map((n) => toggle(n, Array.isArray(p.won) && p.won.includes(n), ['won', n])).join('')}</div></fieldset>` : ''}
		<fieldset><legend>How was it today? <span>(optional)</span></legend><div class="chips">${['Great', 'Okay', 'Didn’t fit'].map((o) => toggle(o, p.outcome === o, ['outcome', o])).join('')}</div></fieldset>
		<div class="field"><label for="pn">Note <span class="optional">(optional)</span></label><textarea id="pn" rows="2" data-set="play.note">${esc(p.note)}</textarea></div>
		<div class="sticky">${button(l.id ? 'Save' : 'Log a play', 'savePlay', 'primary')}${button('Cancel', 'close')}</div></div>
		${l.id ? `<div class="remove">${l.sure ? `<p>Delete this play?</p><div class="chips">${button('Cancel', ['sure', ''])}${button('Yes, delete', 'deletePlay', 'danger')}</div>` : button('Delete', ['sure', '1'], 'danger')}</div>` : ''}`
	};
};
function openPlay(id, back = false) { const p = P(id); open('play', { id: p.id, back, draft: { ...p, won: Array.isArray(p.won) ? [...p.won] : p.won } }, p.who); }
function logPlay(g = 1) { open('play', { draft: play(g, app.today, 'Home', '', []) }); }
let gameExtra = () => '', gameMain = (g) => button('Log a play', ['log', g.id], 'primary');
def.game = (l) => {
	const g = G(l.id), plays = sorted(app.plays.filter((p) => p.g === g.id));
	return { title: g.title, theme: Posters.posterStyle(g), page: `<div class="big">${poster(g, true)}</div><div class="inner"><h2>${esc(g.title)}</h2><div class="main">${gameMain(g)}<button type="button" class="quiet" ${does('editGame', g.id)}>Edit</button></div>
	${gameExtra(g)}<div class="basics"><div><b>${g.min}–${g.max}</b><span>Players</span></div><div><b>${g.from === g.to ? g.to : `${g.from}–${g.to}`} min</b><span>Playing time</span></div><div><b>${g.complexity}</b><span>Complexity</span></div></div>
	<div class="folds">${fold('plays', 'Plays', plays.length ? `${plays.length}, last on ${shortDay(plays[0].day)}` : 'None yet', plays.length ? rowsOf(plays.slice(0, 5).map((p) => `<button type="button" class="row" style="min-height:52px" ${does('play', p.id)}><span class="text"><b>${longDay(p.day)}</b>${line([p.who.join(', '), resultText(p)].filter(Boolean).join('. '))}</span></button>`)) : '')}</div></div>` };
};
function suggestion(l) { const list = l.order.map(G).filter((g) => fits(g, l.players, l.minutes)); return { list, g: list.find((g) => !l.passed.includes(g.id)) }; }
let askTop = (l) => segmented('How many players?', PLAYER_OPTIONS, l.players, 'askPlayers', true);
def.ask = (l) => {
	const { list, g } = suggestion(l), last = g && sorted(app.plays.filter((p) => p.g === g.id))[0];
	return { title: 'What shall we play?', body: `<div class="stack" style="gap:12px">${askTop(l)}${segmented('How much time do you have?', TIME_OPTIONS, l.minutes, 'askMinutes')}</div>
	<div class="answer" aria-live="polite">${g ? `<div class="suggested" data-key="s-${g.id}"><span>${poster(g)}</span><div><h3>${esc(g.title)}</h3><p>${l.players ? `Fits ${count(l.players, 'player')}, ` : ''}up to ${g.to} min. ${last ? `Last played on ${shortDay(last.day)}.` : 'No play logged yet.'}</p>${warning(g)}</div></div>` : list.length ? `<h3>That was every game that fits</h3><p>Change an answer above, or go through them once more.</p>` : `<h3>No game fits</h3><p>Change an answer above.</p>`}</div>
	${list.length ? `<div class="sticky">${g ? button('Let’s play this', ['letsPlay', g.id], 'primary') : ''}${button(g ? 'Another one' : 'Start again', 'another')}</div>` : ''}` };
};

const isDark = () => (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
const on = {
	variant: (id) => { history.replaceState(null, '', `#${id}`); begin(id, app.data); },
	state: () => begin(app.variant, (app.data + 1) % config.states.length),
	theme: () => { document.documentElement.dataset.theme = isDark() ? 'light' : 'dark'; draw(); },
	go: (id) => { app.page = id; draw(); $('.screen').scrollTop = 0; },
	close: () => close(), closeAll: () => close(app.layers.length),
	dismiss: () => { app.toast = null; draw(); },
	undo: () => { const { undo } = app.toast; app.toast = null; undo(); draw(); },
	game: (id) => open('game', { id }), play: (id) => openPlay(id, !!top_() && !def[top_().name](top_()).page), log: (id) => logPlay(Number(id) || 1),
	ask: () => { open('ask', { players: app.players, minutes: app.minutes, passed: [], order: [1, 7, 9, 4, 2, 14, 8, 6, 11, 10, 3, 12, 5, 13, 15] }); },
	askPlayers: (n) => { top_().players = Number(n); draw(); }, askMinutes: (n) => { top_().minutes = Number(n); draw(); },
	another: () => { const l = top_(), { g } = suggestion(l); l.passed = g ? [...l.passed, g.id] : []; draw(); },
	letsPlay: (id) => { close(); logPlay(Number(id)); },
	players: (n) => { app.players = Number(n); draw(); }, minutes: (n) => { app.minutes = Number(n); draw(); },
	fold: (id) => { app.folds[id] = !app.folds[id]; draw(); },
	token: (id, i) => { takeToken(id, Number(i)); draw(); $(`#f-${id}`)?.focus(); },
	untoken: (id, n) => { const f = field(id); f.value = f.value.filter((x) => x !== n); changedField(id); draw(); },
	won: (v) => { const p = top_().draft; if (v === 'yes' || v === 'no') p.won = p.won === (v === 'yes') ? [] : v === 'yes'; else { const w = Array.isArray(p.won) ? p.won : []; p.won = w.includes(v) ? w.filter((x) => x !== v) : [...w, v]; } draw(); },
	outcome: (o) => { const p = top_().draft; p.outcome = p.outcome === o ? '' : o; draw(); },
	sure: (v) => { top_().sure = !!v; draw(); },
	savePlay: () => { const l = top_(), who = field(l.key).value, p = { ...l.draft, who }; if (Array.isArray(p.won)) p.won = G(p.g).together ? [] : p.won.filter((n) => who.includes(n)); if (l.id) app.plays = app.plays.map((x) => (x.id === l.id ? p : x)); else app.plays.push(p); close(); savedPlay(p, !l.id); toast(l.id ? 'Saved.' : 'Logged.'); },
	deletePlay: () => { const { id } = top_(); app.plays = app.plays.filter((p) => p.id !== id); close(); deletedPlay(); toast('Play deleted.'); },
	outside: (what) => toast(`${what} is not part of this draft.`),
	editGame: () => toast('Editing a game is not part of this draft.')
};
let savedPlay = () => {}, deletedPlay = () => {};
const setters = { search: (v) => (app.search = v), 'play.g': (v) => { const d = top_().draft; d.g = Number(v); d.won = []; }, 'play.day': (v) => (top_().draft.day = v || app.today), 'play.loc': (v) => (top_().draft.loc = v), 'play.note': (v) => (top_().draft.note = v) };

let fresh = () => ({});
function begin(variant, data = 0) {
	clearTimeout(toastTimer);
	$('#phone').replaceChildren();
	lastId = 0;
	app = { variant, data, page: 'games', layers: [], toast: null, games: freshGames(), plays: [], today: '2026-12-20', fields: {}, folds: {}, search: '', players: 0, minutes: 0 };
	Object.assign(app, fresh());
	draw();
}
function start() {
	document.addEventListener('click', (e) => {
		if (e.target.matches('[data-backdrop]')) return close();
		const el = e.target.closest('[data-do]');
		if (!el || el.disabled) return;
		if (el.nodeName === 'SUMMARY') e.preventDefault();
		const [name, ...args] = el.dataset.do.split('|');
		on[name](...args);
	});
	document.addEventListener('pointerdown', (e) => {
		if (e.target.closest('.list')) return e.preventDefault();
		let any = false;
		for (const [id, f] of Object.entries(app.fields)) if (f.open && !e.target.closest(`[data-tokens="${id}"]`)) { f.open = false; any = true; }
		// Not during the tap itself, otherwise its target would move away.
		if (any) setTimeout(draw, 250);
	});
	document.addEventListener('mousedown', (e) => { if (e.target.closest('.list')) e.preventDefault(); });
	const showList = (id) => { draw(); $(`#l-${id}`)?.scrollIntoView({ block: 'nearest' }); };
	document.addEventListener('click', (e) => { const id = e.target.dataset?.token; if (id) { field(id).open = true; showList(id); } });
	document.addEventListener('input', (e) => {
		const { token, set } = e.target.dataset;
		if (token) { const f = field(token); f.text = e.target.value; f.open = true; if (f.text.includes(',')) { f.text = f.text.replace(/,.*/, ''); takeToken(token, 0); } f.active = f.text.trim() ? 0 : -1; showList(token); }
		else if (set) { setters[set](e.target.value); draw(); }
	});
	document.addEventListener('keydown', (e) => {
		const id = e.target.dataset?.token, f = id && field(id);
		if (f && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); f.open = true; const n = found(f).length; f.active = n ? (f.active + (e.key === 'ArrowDown' ? 1 : n - (f.active < 0 ? 0 : 1))) % n : -1; showList(id); }
		else if (f && e.key === 'Enter') { e.preventDefault(); if (f.active >= 0 || f.text.trim()) { takeToken(id, Math.max(f.active, 0)); draw(); } }
		else if (f && e.key === 'Backspace' && !f.text && f.value.length) { f.value.pop(); changedField(id); draw(); }
		else if (e.key === 'Escape') { if (f?.open) { f.open = false; draw(); } else if (app.layers.length) close(); }
	});
	const wanted = location.hash.slice(1).toUpperCase();
	begin(config.variants.some(([id]) => id === wanted) ? wanted : 'A');
}
