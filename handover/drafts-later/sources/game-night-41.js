config.variants = [
	['A', 'Evening bar', 'While the evening runs, a bar above the navigation knows place and people on every page, and each poster gets a + that logs a play at once.'],
	['B', 'Tonight page', 'Starts with last time’s group in one tap. The evening gets a page of its own with the game on the table, its help and the list of plays.'],
	['C', 'Names as filter', 'A switch on the Games page: names replace the number of players and filter the collection. A play is logged on the page of the game.']
];
ICONS.night = ICONS.tonight;
fresh = () => ({
	page: 'games', today: '2026-12-19', night: null, last: { place: 'Home', who: ['Mia', 'Tom', 'Lea'] },
	plays: [play(1, '2026-12-12', 'Home', 'Mia Tom Lea', 'Mia'), play(2, '2026-12-12', 'Home', 'Mia Tom Lea', 'Tom'), play(6, '2026-12-05', 'At Lea’s', 'Mia Tom Lea', true), play(8, '2026-11-28', 'Cabin', 'Mia Tom Sam', 'Sam'), play(3, '2026-11-21', 'Home', 'Mia Tom Lea Sam', 'Lea Sam'), play(4, '2026-11-14', 'Home', 'Mia Tom', 'Mia'), play(9, '2026-10-31', 'Home', 'Mia Lea', 'Lea')]
});
const PLACES = ['Home', 'Cabin', 'Elsewhere'];
const night = () => app.night;
const tonights = () => night().plays.map(P).filter(Boolean);
const groupText = (who) => (who.length ? who.join(', ') : 'Nobody chosen yet');
const at = (place) => (place === 'Cabin' ? 'At the cabin' : place === 'Home' ? 'At home' : place || 'Somewhere else');
const howOften = (id) => tonights().filter((p) => p.g === id).length;

function beginNight(place, who) {
	app.night = { place, who: [...who], plays: [], table: null };
	app.minutes = 0;
	if (app.variant === 'B') app.page = 'tonight';
}
/** The one tap: place and people are known already. */
function logTonight(id) {
	const g = G(id), p = play(g.id, app.today, night().place, night().who.join(' '), []);
	app.plays.push(p); night().plays.push(p.id);
	return p;
}
function takeBack(id) { app.plays = app.plays.filter((p) => p.id !== id); if (night()) night().plays = night().plays.filter((x) => x !== id); }
savedPlay = (p, isNew) => { if (isNew && night() && p.day === app.today) night().plays.push(p.id); };
deletedPlay = () => { if (night()) night().plays = night().plays.filter((id) => P(id)); };

/* Setting up; also for changing it later */
def.setup = (l) => {
	const own = !PLACES.slice(0, 2).includes(l.place);
	return { title: night() ? 'Place and people' : 'Game night', body: `<div class="stack">${segmented('Where are you?', PLACES.map((p) => [p, p]), own ? 'Elsewhere' : l.place, 'place')}
	${own ? `<div class="field"><label for="where">Where?</label><input id="where" data-set="where" maxlength="200" value="${esc(l.place === 'Elsewhere' ? '' : l.place)}"></div>` : ''}
	${peopleField(l.key, 'Who is playing?')}
	<div class="sticky">${button(night() ? 'Save' : 'Start', 'saveSetup', 'primary', field(l.key).value.length ? '' : 'disabled')}${button('Cancel', 'close')}</div></div>` };
};
setters.where = (v) => (top_().place = v || 'Elsewhere');
on.place = (v) => { top_().place = v; draw(); };
on.setup = () => { const from = night() ?? app.last; open('setup', { place: from.place }, from.who); };
on.saveSetup = () => {
	const l = top_(), who = field(l.key).value, place = l.place === 'Elsewhere' ? 'Somewhere else' : l.place;
	if (night()) Object.assign(night(), { place, who: [...who] }); else beginNight(place, who);
	close();
	if (app.variant !== 'C') $('.screen').scrollTop = 0;
};
on.again = () => { beginNight(app.last.place, app.last.who); draw(); $('.screen').scrollTop = 0; };

/* Who starts? */
def.starter = (l) => ({ title: 'Who starts?', body: `<div class="drawn"><div class="names" aria-hidden="true">${night().who.map((n, i) => `<span class="${i === l.at ? 'hit' : ''}">${esc(n)}</span>`).join('')}</div><b aria-live="polite">${l.done ? esc(night().who[l.at]) : '…'}</b></div><div class="sticky">${button('Draw again', 'draw', '', l.done ? '' : 'disabled')}${button('Done', 'close', 'primary')}</div>` });
on.starter = () => { open('starter', { at: 0, done: false }); on.draw(); };
on.draw = () => {
	const l = top_(), n = night().who.length, end = Math.floor(Math.random() * n), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
	l.done = false;
	let steps = still || n < 2 ? 0 : n * 2 + ((end - l.at + n) % n);
	const step = () => { if (top_() !== l) return; if (steps-- > 0) { l.at = (l.at + 1) % n; draw(); setTimeout(step, 90); } else { l.at = end; l.done = true; draw(); } };
	step();
};
const starterButton = (variant = '') => button('Who starts?', 'starter', variant, night().who.length > 1 ? '' : 'disabled');

/* At the table: rules, setup, cheat sheet, missing part */
const bullets = (text) => `<ul class="dots">${text.split('\n').filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
function help(g, asFolds = true) {
	const items = [g.setup && ['setup', 'Setup', `<p class="pre">${esc(g.setup)}</p>`], g.cheat && ['cheat', 'We always forget', bullets(g.cheat)]].filter(Boolean);
	const links = `<div class="chips" style="gap:0 20px">${g.rules ? `<button type="button" class="quiet" ${does('rules', g.id)}>Rules</button>` : ''}${app.variant === 'B' || !(items.length || g.rules || g.missing) ? `<button type="button" class="quiet" ${does('notes', g.id)}>${items.length || g.rules || g.missing ? 'Edit notes' : 'Add rules or notes'}</button>` : ''}</div>`;
	return `${items.length ? (asFolds ? `<div class="folds">${items.map(([id, t, c]) => fold(id, t, '', c)).join('')}</div>` : `<div class="stack">${items.map(([, t, c]) => `<div><h3>${t}</h3>${c}</div>`).join('')}</div>`) : ''}${links}`;
}
on.rules = (id) => toast(`Opens the rules of ${G(id).title}.`);
def.notes = (l) => ({ title: 'At the table', theme: Posters.headerStyle(G(l.id)), body: `<div class="stack">${[['rules', 'Rules link', 1], ['setup', 'Setup note', 2], ['cheat', 'What you always forget', 3], ['missing', 'Missing part', 1]].map(([k, t, n]) => `<div class="field"><label for="n-${k}">${t}</label>${n > 1 ? `<textarea id="n-${k}" rows="${n}" data-set="note.${k}">${esc(l.draft[k])}</textarea>` : `<input id="n-${k}" data-set="note.${k}" value="${esc(l.draft[k])}">`}</div>`).join('')}<div class="sticky">${button('Save', 'saveNotes', 'primary')}${button('Cancel', 'close')}</div></div>` });
for (const k of ['rules', 'setup', 'cheat', 'missing']) setters[`note.${k}`] = (v) => (top_().draft[k] = v);
on.notes = (id) => { const { rules, setup, cheat, missing } = G(id); open('notes', { id, draft: { rules: rules && 'https://example.org/rules.pdf', setup, cheat, missing } }); };
on.editGame = (id) => on.notes(id);
on.saveNotes = () => { const l = top_(); Object.assign(G(l.id), l.draft); close(); toast('Saved.'); };

/* The evening as a sheet (A and C) and its end */
const tonightRow = (p) => row(G(p.g), [line(resultText(p), true), line(p.outcome, true), line(p.who.join(', ')), line(p.note)], ['play', p.id]);
const tonightList = () => { const list = [...tonights()].reverse(); return list.length ? `<div>${rowsOf(list.map(tonightRow))}</div>` : `<p class="muted">No play logged yet.</p>`; };
const groupLine = () => `<div class="group"><p><b>${esc(at(night().place))}</b><span class="muted">${esc(groupText(night().who))}</span></p><button type="button" class="quiet" ${does('setup')}>Change</button></div>`;
def.evening = () => night() ? { title: 'Tonight', body: `<div class="stack">${groupLine()}<div class="two">${starterButton()}${button('End the evening', 'end')}</div>${tonightList()}</div>` } : { title: 'Tonight', body: '' };
on.evening = () => open('evening');
def.end = (l) => ({ title: 'End the evening', back: l.back, body: night() ? `<div class="stack">${tonights().length ? `<ul class="rows">${tonights().map((p) => `<li>${tonightRow(p)}</li>`).join('')}</ul>` : `<p class="muted">No play logged yet.</p>`}
	<div class="field"><label for="forgot">Played something else?</label><select id="forgot" data-set="forgot"><option value="" selected>Choose a game</option>${app.games.map((g) => `<option value="${g.id}">${esc(g.title)}</option>`).join('')}</select></div>
	<div class="sticky">${button('End the evening', 'finish', 'primary')}${button('Keep playing', 'close')}</div></div>` : '' });
setters.forgot = (v) => { if (v) { const p = logTonight(v); toast(`${G(v).title} logged.`, () => takeBack(p.id)); } };
on.end = () => open('end', { back: !!top_() });
on.finish = () => {
	const kept = night(), n = tonights().length, page = app.page;
	app.last = { place: kept.place, who: kept.who };
	app.night = null; app.players = 0;
	if (app.page === 'tonight') app.page = 'diary';
	app.layers = []; delete app.fields.group;
	toast(n ? `Good night! ${count(n, 'play')} in the diary.` : 'Good night!', () => { app.night = kept; app.page = page; });
	$('.nav [aria-current]')?.focus({ preventScroll: true });
};

/* Logging with one tap; the message offers Undo */
on.quick = (id) => { const p = logTonight(id); toast(`${G(id).title} logged.`, () => takeBack(p.id)); };

/* The suggestion knows the evening */
const usualAsk = on.ask, usualTop = askTop;
on.ask = () => { usualAsk(); if (night()) { top_().players = night().who.length; draw(); } };
askTop = (l) => (night() ? '' : usualTop(l));
const usualPlay = on.letsPlay;
on.letsPlay = (id) => {
	if (!night()) return usualPlay(id);
	close();
	if (app.variant === 'B') { night().table = Number(id); app.page = 'tonight'; draw(); $('.screen').scrollTop = 0; } else open('game', { id });
};

/* The page of a game while the evening runs */
gameMain = (g) => {
	if (!night()) return button('Log a play', ['log', g.id], 'primary');
	if (app.variant !== 'C') return button('Played', ['quick', g.id], 'primary');
	const p = tonights().filter((x) => x.g === g.id).at(-1);
	if (!p || app.anew === g.id) return button('Played', ['here', g.id], 'primary');
	return `<div class="logged"><div class="state">${icon('check')}<span>Logged</span><button type="button" class="quiet" ${does('unlog', p.id)}>Undo</button><button type="button" class="quiet" style="margin-left:0" ${does('anew', g.id)}>Once more</button></div>
	<fieldset><legend>${g.together ? 'Did you win?' : 'Who won?'} <span>(optional)</span></legend><div class="chips">${(g.together ? ['Yes', 'No'] : p.who).map((n) => toggle(n, g.together ? p.won === (n === 'Yes') : p.won.includes?.(n), ['wonHere', p.id, n])).join('')}</div></fieldset></div>`;
};
on.here = (id) => { app.anew = null; logTonight(id); draw(); };
on.anew = (id) => { app.anew = Number(id); draw(); };
on.unlog = (id) => { takeBack(Number(id)); draw(); };
on.wonHere = (id, n) => { const p = P(id); if (G(p.g).together) p.won = p.won === (n === 'Yes') ? [] : n === 'Yes'; else p.won = p.won.includes(n) ? p.won.filter((x) => x !== n) : [...p.won, n]; draw(); };
gameExtra = (g) => `${warning(g)}${night() && app.variant !== 'B' ? `<div class="two">${starterButton()}</div>` : ''}<div>${help(g)}</div>`;

/* A */
const plusTile = (g) => `${tileHtml(g)}<span class="logit"><button type="button" class="gives" aria-label="Log ${esc(g.title)}" ${does('quick', g.id)}>${icon('plus')}${howOften(g.id) ? `<span class="n">${howOften(g.id)}</span>` : ''}</button></span>`;
/* B */
function tonightPage() {
	const n = night(), g = n.table && G(n.table);
	return pageBar('Tonight', { action: button('End', 'end', 'primary') }) + `<div class="tonight">${groupLine()}
	${g ? `<section class="table" data-key="table-${g.id}" style="${Posters.posterStyle(g)}" aria-label="On the table"><div class="head">${poster(g)}<div class="text"><h2>${esc(g.title)}</h2>${warning(g)}</div></div><div class="under">${button('Played', ['doneTable', g.id], 'primary')}<div class="two">${starterButton()}${button('Other game', 'pick')}</div>${help(g)}</div></section>`
		: `<div class="two">${button('Pick a game', 'pick', 'primary')}${button('What shall we play?', 'ask')}</div>`}
	<section><h2>Played</h2>${tonightList()}</section></div>`;
}
on.pick = () => { app.search = ''; open('pick'); };
def.pick = () => {
	const n = night().who.length, list = app.games.filter((g) => g.title.toLowerCase().includes(app.search.trim().toLowerCase())).sort((a, b) => fits(b, n) - fits(a, n) || a.title.localeCompare(b.title));
	return { title: 'Pick a game', body: `<input type="search" aria-label="Search games" placeholder="Search" autocomplete="off" data-set="search" value="${esc(app.search)}"><ul class="rows picker">${list.map((g) => `<li data-key="pick-${g.id}">${row(g, [line(fits(g, n) ? facts(g) : `Not for ${count(n, 'player')}`), warning(g)], ['table', g.id])}<button type="button" class="add gives" aria-label="Log ${esc(g.title)}" ${does('quick', g.id)}>${icon('plus', 22)}</button></li>`).join('')}</ul>${list.length ? '' : '<p class="muted" style="margin-top:16px">No game has that name.</p>'}` };
};
on.table = (id) => { night().table = Number(id); app.search = ''; close(); $('.screen').scrollTop = 0; };
on.doneTable = (id) => { const p = logTonight(id); night().table = null; toast(`${G(id).title} logged.`, () => { takeBack(p.id); if (night()) night().table = Number(id); }); $('.screen').scrollTop = 0; };
/* C */
changedField = (id) => { if (id === 'group' && night()) night().who = [...field('group').value]; };
on.nightSwitch = () => {
	if (night()) return on.end();
	beginNight(app.last.place, app.last.who); delete app.fields.group; field('group', [...app.last.who]); draw();
};
on.nightPlace = (v) => { night().place = v; draw(); };
const switchRow = () => `<div class="nightrow"><button type="button" class="slider" role="switch" aria-checked="${!!night()}" ${does('nightSwitch')}><span class="track"></span>Game night</button>${night() ? `<button type="button" class="quiet" ${does('starter')}>Who starts?</button>` : ''}</div>`;
const cFilters = () => `<div class="filters">${switchRow()}${night() ? `${peopleField('group', 'Who is playing?', '')}<div class="field"><label for="np">Where are you?</label><select id="np" data-set="nightPlace">${['Home', 'Cabin', 'At Lea’s', 'Somewhere else'].map((p) => `<option ${p === night().place ? 'selected' : ''}>${p}</option>`).join('')}</select></div>` : segmented('How many players?', PLAYER_OPTIONS, app.players, 'players', true)}${segmented('How much time do you have?', TIME_OPTIONS, app.minutes, 'minutes')}</div>`;
setters.nightPlace = (v) => (night().place = v);
const strip = () => tonights().length ? `<button type="button" class="strip" ${does('evening')}><span class="minis" aria-hidden="true">${tonights().slice(-3).map((p) => `<span class="m" data-key="m-${p.id}">${poster(G(p.g))}</span>`).join('')}</span><b>${count(tonights().length, 'play')} tonight</b>${icon('next', 20)}</button>` : '';

config.pages.games = () => {
	const head = pageBar('Games', { action: addGame(), below: searchField() }), v = app.variant, n = night();
	if (v === 'C') return `${head}<div class="start">${askCard()}${cFilters()}${n ? strip() : ''}</div>${wall(tileHtml, n ? n.who.length : app.players)}`;
	const entry = n ? '' : v === 'A' ? button('Start a game night', 'setup', 'full') : `<div class="again"><p><b>Game night</b><br><span class="muted">${esc(at(app.last.place))} with ${esc(names(app.last.who))}, like last time</span></p><div class="two">${button('Start', 'again', 'primary')}${button('Change', 'setup')}</div></div>`;
	return `${head}<div class="start">${askCard()}${entry}${n && v === 'A' ? `<div class="filters">${segmented('How much time do you have?', TIME_OPTIONS, app.minutes, 'minutes')}</div>` : filters()}</div>${wall(n && v === 'A' ? plusTile : tileHtml, n && v === 'A' ? n.who.length : app.players)}`;
};
config.pages.tonight = tonightPage;
config.nav = () => (app.variant === 'B' && night() ? [['tonight', 'Tonight'], ...NAV] : NAV);
config.extra = (covered) => {
	const bar = app.variant === 'A' && night();
	$('#phone').classList.toggle('running', !!bar);
	return bar ? `<button type="button" class="evening" data-key="evening" ${covered ? 'inert' : ''} ${does('evening')}><span class="words"><b>Tonight, ${esc(at(night().place).replace(/^A/, 'a'))}</b><small>${esc(groupText(night().who))}</small></span><span>${tonights().length ? count(tonights().length, 'play') : ''}</span>${icon('up', 20)}</button>` : '';
};
