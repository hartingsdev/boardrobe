config.variants = [
	['A', 'Pile and sheet', 'Several plays look like a small pile with a number. One play opens directly, several open a sheet, and Back returns to it.'],
	['B', 'Opens in place', 'Several games share the square. Tapping a day opens its plays right below the week, without a sheet. A second tap closes it.'],
	['C', 'Filters the list', 'A strip on the poster says how many. Tapping a day with several plays reduces the list below to that day.']
];
fresh = () => ({
	page: 'diary', day: null,
	plays: [
		play(1, '2026-12-20', 'Home', 'Mia Tom Lea', 'Mia'), play(3, '2026-12-20', 'Home', 'Mia Tom Lea Sam', 'Lea Sam'), play(9, '2026-12-20', 'Home', 'Mia Lea', 'Lea', { note: 'Decided by one gem.' }),
		...Array.from({ length: 11 }, (_, i) => play(6, '2026-12-18', 'Cabin', 'Mia Tom Lea', ![3, 6, 9].includes(i))), play(8, '2026-12-18', 'Cabin', 'Mia Tom Lea', 'Tom'),
		play(7, '2026-12-16', 'Home', 'Mia Jonas', 'Jonas'),
		play(11, '2026-12-13', 'Home', 'Nora Mia', 'Nora'), play(11, '2026-12-13', 'Home', 'Nora Mia', 'Mia'),
		play(2, '2026-12-12', 'Home', 'Mia Tom', 'Tom'), play(14, '2026-12-12', 'Home', 'Mia Tom', 'Mia'),
		play(5, '2026-12-05', 'At Lea’s', 'Lea Tom Mia', 'Tom', { outcome: 'Great' }),
		play(4, '2026-11-28', 'Home', 'Mia Tom', 'Mia'), play(12, '2026-11-21', 'Home', 'Mia Tom Lea Sam Nora', true), play(3, '2026-11-21', 'Home', 'Mia Tom Lea Sam Nora', 'Nora Sam'), play(10, '2026-11-08', 'Home', 'Mia Sam', false)
	]
});
const label = (day, plays) => `${shortDay(day)}, ${count(plays.length, 'play')}`;
const cells = {
	A: (g, other, n) => `${other ? `<span class="pic behind" data-key="b">${poster(other, true)}</span>` : ''}<span class="pic front" data-key="f">${poster(g, true)}</span>${n > 1 ? `<span class="num">${n}</span>` : ''}`,
	B: (g, other, n) => `<span class="pic ${other ? 'half' : ''}" data-key="f">${poster(g, true)}</span>${other ? `<span class="pic other" data-key="b">${poster(other, true)}</span>` : ''}${n > 1 ? `<span class="num">${n}</span>` : ''}`,
	C: (g, other, n) => `<span class="pic" data-key="f">${poster(g, true)}${n > 1 ? `<span class="times">×${n}</span>` : ''}</span>`
};
function cell(day, i) {
	const plays = onDay(day);
	if (!plays.length) return plainDay(day, i);
	const g = G(plays[0].g), other = plays.map((p) => p.g).find((id) => id !== g.id);
	const chosen = app.day === day, many = plays.length > 1;
	const cls = [day === app.today && 'today', app.variant === 'A' && other && 'pile', chosen && 'opened', app.variant === 'C' && app.day?.slice(0, 7) === day.slice(0, 7) && !chosen && 'dim'].filter(Boolean).join(' ');
	const state = app.variant === 'B' ? `aria-expanded="${chosen}"` : app.variant === 'C' && many ? `aria-pressed="${chosen}"` : '';
	return `<button type="button" class="day played ${cls}" data-key="${day}" aria-label="${label(day, plays)}" ${state} ${does('day', day)}>${cells[app.variant](g, other && G(other), plays.length)}</button>`;
}
/* B: below the week */
function below(week) {
	if (app.variant !== 'B' || !week.includes(app.day)) return '';
	const plays = onDay(app.day);
	return plays.length ? `<div class="inline" data-key="inline" style="--col:${weekday(app.day)}"><header><h3>${longDay(app.day)}</h3><button type="button" class="close" aria-label="Close" ${does('day', app.day)}>${icon('close', 20)}</button></header>${rowsOf(plays.map((p) => playRow(p, ['play', p.id], { day: false })))}</div>` : '';
}
/* C: only that day in the list of its month */
function listOf(month, plays) {
	if (app.variant !== 'C' || !app.day?.startsWith(month)) return rowsOf(plays.map((p) => playRow(p, ['play', p.id])));
	return `<div class="listhead"><h3>${longDay(app.day)}</h3><button type="button" class="quiet" ${does('day', app.day)}>Show all</button></div>${rowsOf(onDay(app.day).map((p) => playRow(p, ['play', p.id], { day: false })))}`;
}
config.pages.diary = () => diaryPage(cell, below, listOf);
def.day = (l) => ({ title: longDay(l.day), body: rowsOf(onDay(l.day).map((p) => playRow(p, ['play', p.id], { day: false }))) });
const calm = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
on.day = (day) => {
	const plays = onDay(day);
	if (app.variant === 'A') return plays.length === 1 ? openPlay(plays[0].id) : open('day', { day });
	if (app.variant === 'C' && plays.length === 1) return openPlay(plays[0].id);
	app.day = app.day === day ? null : day;
	draw();
	if (!app.day) return;
	const screen = $('.screen'), box = screen.getBoundingClientRect();
	if (app.variant === 'B') {
		const panel = $('.inline').getBoundingClientRect(), cut = panel.bottom - box.bottom + 12;
		// As far as needed, but the tapped day stays in view.
		const room = $(`[data-key="${day}"]`).getBoundingClientRect().top - box.top - 68;
		if (cut > 0) screen.scrollBy({ top: Math.min(cut, room), behavior: calm() });
	} else {
		const head = $('.listhead').getBoundingClientRect().top - box.top, want = box.height * 0.5;
		if (head > want) screen.scrollBy({ top: Math.min(head - want, $(`[data-key="${day}"]`).getBoundingClientRect().top - box.top - 68), behavior: calm() });
	}
};
deletedPlay = () => {
	const l = top_();
	if (l?.name === 'day' && !onDay(l.day).length) close();
	if (app.day && !onDay(app.day).length) app.day = null;
};
