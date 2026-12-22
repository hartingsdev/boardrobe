config.variants = [
	['A', 'Short list', 'Up to four statements as rows, the strongest of each kind. A tap shows the plays behind it.'],
	['B', 'One at a time', 'One statement as a card in the colours of the game. The arrows or a swipe show the next. With too little data there is no card at all.'],
	['C', 'Folded list', 'One line per question with its best answer. Unfolded it lists every game the answer is true for.']
];
config.states = [['60 plays'], ['4 plays']];
/* The statements are worked out from these plays, so that every number can be checked in the lists. */
const many = () => [
	...[['2026-12-19', 'Mia Tom Lea', 'Mia'], ['2026-12-06', 'Mia Tom', 'Mia'], ['2026-11-15', 'Mia Tom Sam', 'Tom'], ['2026-10-24', 'Mia Lea', 'Mia'], ['2026-09-12', 'Mia Tom Lea', 'Mia'], ['2026-07-04', 'Mia Tom', 'Lea'], ['2026-05-16', 'Mia Nora', 'Mia'], ['2026-03-21', 'Mia Tom Lea', 'Mia'], ['2026-02-07', 'Mia Tom Lea', 'Tom']].map(([d, w, x]) => play(1, d, 'Home', x === 'Lea' && !w.includes('Lea') ? w + ' Lea' : w, x)),
	...[['2026-12-12', 'Tom'], ['2026-10-03', 'Tom'], ['2026-08-15', 'Lea'], ['2026-05-02', 'Tom'], ['2026-01-17', 'Tom']].map(([d, x]) => play(5, d, 'Home', x === 'Lea' ? 'Mia Tom Lea' : 'Mia Tom Sam', x)),
	...['2026-12-13', '2026-11-29', '2026-11-28', '2026-10-18', '2026-10-17', '2026-08-29', '2026-08-28'].map((d, i) => play(6, d, i % 3 ? 'Home' : 'At Lea’s', 'Mia Tom Lea', i !== 3)),
	...[['2026-10-11', 'Sam'], ['2026-10-10', 'Mia'], ['2026-08-08', 'Tom'], ['2026-08-07', 'Nora'], ['2026-06-20', 'Mia'], ['2026-04-05', 'Tom']].map(([d, x], i) => play(8, d, 'Cabin', i % 2 ? 'Mia Tom Nora' : 'Mia Tom Sam', x)),
	...[['2026-10-12', 'Nora'], ['2026-08-09', 'Mia'], ['2026-06-21', 'Sam'], ['2026-04-06', 'Nora']].map(([d, x]) => play(15, d, 'Cabin', 'Mia Tom Sam Nora', x)),
	...[['2026-12-18', 'Lea Sam'], ['2026-11-07', 'Mia Tom'], ['2026-09-26', 'Nora Jonas'], ['2026-06-13', 'Mia Lea'], ['2026-03-07', 'Tom Sam'], ['2025-12-31', 'Nora Lea']].map(([d, x], i) => play(3, d, i % 2 ? 'At Lea’s' : 'Home', 'Mia Tom Lea Sam Nora Jonas', x)),
	...[['2026-12-05', 'Lea'], ['2026-09-19', 'Mia'], ['2026-06-06', 'Lea'], ['2026-01-31', 'Lea'], ['2026-01-03', 'Lea'], ['2026-04-25', 'Tom']].map(([d, x], i) => play(2, d, 'Home', i % 2 ? 'Mia Lea Tom' : 'Mia Lea Sam', x)),
	...[['2026-11-21', 'Mia'], ['2026-07-18', 'Jonas'], ['2026-02-14', 'Tom']].map(([d, x]) => play(4, d, 'Home', 'Mia Tom Jonas', x)),
	...[['2026-11-01', 'Tom'], ['2026-07-25', 'Mia'], ['2026-03-28', 'Sam'], ['2026-02-21', 'Mia']].map(([d, x], i) => play(7, d, i % 2 ? 'Cabin' : 'Home', 'Mia Tom Sam', x)),
	...[['2026-09-05', 'Mia'], ['2026-05-30', 'Lea'], ['2026-01-10', 'Mia']].map(([d, x]) => play(9, d, 'Home', 'Mia Lea', x)),
	...['2026-09-06', '2026-05-31'].map((d, i) => play(10, d, 'Home', i ? 'Mia Sam' : 'Mia Lea', !i)),
	...['2026-11-08', '2026-07-19'].map((d, i) => play(11, d, i ? 'Cabin' : 'Home', 'Mia Tom', i ? 'Tom' : 'Mia')),
	play(12, '2026-04-11', 'At Lea’s', 'Mia Tom Lea Sam Nora', true),
	play(13, '2025-09-13', 'Home', 'Mia Tom Jonas', 'Jonas'), play(14, '2025-11-22', 'Home', 'Mia Lea', 'Lea')
];
const few = () => [play(1, '2026-12-19', 'Home', 'Mia Tom', 'Mia'), play(1, '2026-12-12', 'Home', 'Mia Tom Lea', 'Mia'), play(3, '2026-12-06', 'Home', 'Mia Tom Lea Sam', 'Lea Sam'), play(6, '2026-11-28', 'Home', 'Mia Tom Lea', true)];
fresh = () => { const plays = app.data ? few() : many(); return { page: 'stats', at: 0, plays, games: app.data ? freshGames().slice(0, 7) : freshGames() }; };

const MIN = 5, MAIN = 'Home';
const of = (g) => sorted(app.plays.filter((p) => p.g === g.id));
const monthsSince = (d) => { const [y, m, day] = parts(d), [Y, M, D] = parts(app.today); return (Y - y) * 12 + M - m - (D < day ? 1 : 0); };
function insights() {
	const waited = [], winners = [], groups = [], places = [];
	for (const g of app.games) {
		const plays = of(g), n = plays.length;
		if (n && monthsSince(plays[0].day) >= 12) waited.push({ g, n: monthsSince(plays[0].day), title: `${g.title} has waited ${monthsSince(plays[0].day)} months`, short: `Last played in ${monthTitle(plays[0].day)}`, plays });
		const decided = plays.filter((p) => Array.isArray(p.won) && p.won.length), [best, second] = wins(plays);
		if (decided.length >= MIN && best[1] / decided.length > 0.5 && best[1] > (second?.[1] ?? 0) + 1) winners.push({ g, n: best[1] / decided.length, who: best[0], title: `${best[0]} usually wins ${g.title}`, short: `${best[1]} of ${decided.length} plays`, plays: decided });
		const table = (p) => [...p.who].sort().join();
		if (n >= MIN && plays.every((p) => table(p) === table(plays[0]))) groups.push({ g, n, title: `${g.title} is always the same ${['', '', 'two', 'three', 'four', 'five'][plays[0].who.length]}`, short: `${names(plays[0].who)}, ${n} plays`, plays });
		if (n >= 4 && plays[0].loc !== MAIN && plays.every((p) => p.loc === plays[0].loc)) places.push({ g, n, title: `${g.title} is only played at the ${plays[0].loc}`, short: `${n} plays, never anywhere else`, plays });
	}
	const by = (list) => list.sort((a, b) => b.n - a.n);
	return { winners: by(winners), waited: by(waited), places: by(places), groups: by(groups), never: app.data ? [] : app.games.filter((g) => !of(g).length) };
}
const best = () => { const i = insights(); return [i.winners[0], i.waited[0], i.places[0], i.groups[0]].filter(Boolean); };
const all = () => { const i = insights(); return [i.winners[0], i.waited[0], i.places[0], i.groups[0], i.winners[1], i.waited[1], i.places[1], i.winners[2]].filter(Boolean); };
const behind = (s) => ['behind', s.g.id, s.title];
const sections = {
	A: () => { const list = best(); return `<section><h2>Insights</h2>${list.length ? rowsOf(list.map((s) => row(s.g, [line(s.short)], behind(s), s.title))) : `<p class="nothing">They appear here once you have logged a few more plays.</p>`}</section>`; },
	B: () => {
		const list = all(); if (!list.length) return '';
		const n = ((app.at % list.length) + list.length) % list.length, s = list[n];
		return `<section aria-label="Insights" class="tease" data-swipe><button type="button" class="winner gives wide" data-key="card-${n}" style="${Posters.posterStyle(s.g)}" ${does(...behind(s))}>${poster(s.g)}<span class="text"><b>${esc(s.title)}</b><span>${esc(s.short)}</span></span></button><div class="pager"><button type="button" class="close" aria-label="Previous" ${does('turn', -1)}>${icon('back', 20)}</button><span aria-live="polite">${n + 1} of ${list.length}</span><button type="button" class="close" aria-label="Next" ${does('turn', 1)}>${icon('next', 20)}</button></div></section>`;
	},
	C: () => {
		const i = insights(), items = (list) => rowsOf(list.map((s) => row(s.g, [line(s.short)], behind(s), s.g.title)));
		const long = [...i.waited.map((s) => row(s.g, [line(s.short)], ['game', s.g.id])), ...i.never.map((g) => row(g, [line('No play logged yet')], ['game', g.id]))];
		const later = 'Too few plays';
		return `<section><h2>Insights</h2><div class="folds">${fold('win', 'Who wins', i.winners.length ? `${i.winners[0].who}: ${i.winners[0].g.title}` : later, i.winners.length ? rowsOf(i.winners.map((s) => row(s.g, [line(`${s.who} won ${s.short}`)], behind(s)))) : '')}${fold('wait', 'Long ago', long.length ? count(long.length, 'game') : 'None', long.length ? rowsOf(long) : '')}${fold('place', 'One place', i.places.length ? `${i.places[0].plays[0].loc}: ${i.places[0].g.title}` : later, i.places.length ? items(i.places) : '')}${fold('group', 'Same group', i.groups.length ? i.groups[0].g.title : later, i.groups.length ? items(i.groups) : '')}</div></section>`;
	}
};
config.pages.stats = () => statsPage(sections[app.variant]());
def.behind = (l) => { const s = all().concat(Object.values(insights()).flat()).find((x) => x.title === l.title && x.g.id === l.id); const g = G(l.id), plays = s?.plays ?? of(g); return { title: l.title, body: `<p class="lead">${esc(s?.short ?? 'This has changed with your edit.')}</p>${rowsOf(plays.map((p) => playRow(p, ['play', p.id])))}<div class="sticky">${button(`Open ${esc(g.title)}`, ['game', g.id])}</div>` }; };
on.behind = (id, title) => open('behind', { id: Number(id), title });
on.turn = (n) => { app.at += Number(n); draw(); };
let from = null, swiped = false;
document.addEventListener('pointerdown', (e) => { from = e.target.closest('[data-swipe]') ? e.clientX : null; swiped = false; });
document.addEventListener('pointerup', (e) => { if (from !== null && Math.abs(e.clientX - from) > 40) { swiped = true; on.turn(e.clientX < from ? 1 : -1); } from = null; });
document.addEventListener('click', (e) => { if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; } }, true);
