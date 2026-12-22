const POINTS = [
	{ id: 'bars', title: '1. Niedrige Fenster', pick: 'A',
		what: 'Auf dem quer gehaltenen Handy und bei 400 % Zoom stehen Titel, Suche, Filterzeile und die Leiste unten fest. Für die Spiele bleibt fast nichts, und wer mit Tab durchgeht, sieht das Spiel nicht, auf dem der Fokus steht.',
		all: 'In allen drei Varianten gleich: Sie gelten nur unter 720 px Breite und bis 500 px Höhe. Dort scrollen die Filter mit der Seite, und keine zweite Filterzeile löst sie ab. So verschwindet nichts mehr unter dem Fokus. Es stehen so viele Poster nebeneinander, wie passen, damit eine Kachel möglichst ganz ins Fenster passt.',
		sizes: [[640, 360, '640 × 360, Handy quer'], [320, 256, '320 × 256, Zoom 400 %']], view: 'games',
		cards: { today: ['Heute', 'Scrolle ein Stück oder geh mit Tab zu den Spielen: Bei 320 × 256 bleibt nur ein schmaler Streifen.'],
			A: ['Alles scrollt mit', 'Gut: Das ganze Fenster gehört den Spielen, und nichts kann etwas verdecken. Reines CSS.', 'Kostet: Für Suche, Filter und die anderen Bereiche musst du nach oben. Die Bereiche stehen hier als erste Zeile der Seite, nicht mehr unten. Treffer der Suche stehen wie heute weiter unten.'],
			B: ['Nur die Suche bleibt', 'Gut: Du kannst jederzeit suchen, egal wie weit unten du bist.', 'Kostet: 56 px bleiben belegt, bei 320 × 256 gut ein Fünftel, und eine Kachel passt dort nicht mehr ganz hinein. Für Filter und Bereiche musst du trotzdem nach oben.'],
			C: ['Leisten kommen beim Hochscrollen', 'Gut: Beim Lesen ist alles frei, und ein kurzer Wisch nach oben bringt Suche und Bereiche zurück. Mit Tab bleiben sie weg, bis der Fokus in ihnen steht.', 'Kostet: ein eigenes Skript mit Sonderfällen und Bewegung am Rand. Zurückgeholt belegen beide bei 320 × 256 fast die Hälfte. Die Filter bleiben oben.'] } },
	{ id: 'text', title: '2. Sehr große Schrift', pick: 'A',
		what: 'Wer die Schrift am Handy auf 200 % stellt, sieht unten „Tagebuch“ und „Statistik“ ineinanderlaufen. Auf der Seite „KI verbinden“ passiert dasselbe bei der Wahl der KI.',
		all: 'Die Schrift steht in den Rahmen auf 200 %. Leiste und Auswahl messen sich an der Schriftgröße: Bei normaler Schrift ändert sich nichts, auch nicht auf 320 px. Dass die Poster bei „Was spielen wir?“ über dem Text liegen, ist auch heute so und hier nicht Thema.',
		sizes: [[390, 700, '390 px breit'], [320, 640, '320 px breit']], view: 'games', views: [['games', 'Leiste unten'], ['access', 'Wahl der KI']], zoom: 200,
		cards: { today: ['Heute', 'Die Wörter laufen ineinander, das Symbol ist oben angeschnitten.'],
			A: ['Zwei Zeilen', 'Gut: Alle Wörter stehen da, in der gewählten Größe. Auch die KIs stehen zu zweit nebeneinander.', 'Kostet: Die Leiste wird höher, statt 70 px sind es 97 px auf 390 px Breite und 146 px auf 320 px Breite.'],
			B: ['Nur der aktuelle Bereich hat ein Wort', 'Gut: eine Zeile, volle Größe. Die KIs stehen untereinander.', 'Kostet: Drei Symbole stehen ohne Wort da, gerade für Leute, die schlecht sehen. Screenreader lesen die Namen weiter vor.'],
			C: ['Wörter wachsen nur, bis sie passen', 'Gut: Die Leiste bleibt so hoch und aufgeteilt wie heute.', 'Kostet: Bei etwa 145 % (390 px) und 115 % (320 px) ist Schluss. WCAG 1.4.4 verlangt 200 %. Über den Zoom des Browsers geht das weiter, über die Schriftgröße des Handys nicht. Streng gelesen ist der Punkt damit nicht erfüllt.'] } },
	{ id: 'marks', title: '3. Pflichtfelder', pick: 'A',
		what: 'Titel und Ort sind beim Spiel nötig, Spiel und Datum bei der Partie. Das steht nirgends. „(optional)“ steht nur an einigen Feldern, obwohl fast alle optional sind.',
		all: 'Schick ein Formular leer ab, dann kommt die Meldung wie in der App. Diese Änderung sieht man auch bei normalem Fenster.',
		sizes: [[390, 700, '390 px breit'], [320, 640, '320 px breit']], view: 'game', views: [['game', 'Spiel hinzufügen'], ['play', 'Partie eintragen']],
		cards: { today: ['Heute', '„(optional)“ steht an wenigen Feldern, und an den nötigen steht nichts.'],
			A: ['Wort an den nötigen Feldern', 'Gut: zwei Wörter pro Formular, direkt am Feld. Screenreader lesen sie mit, auch bei „Orte“, wo es sonst kein Zeichen dafür gibt.', 'Kostet: „(optional)“ fällt weg. Dass der Rest leer bleiben darf, muss man sich denken.'],
			B: ['„(optional)“ an allen anderen', 'Gut: An jedem Feld steht, dass es leer bleiben darf, mit dem Wort von heute.', 'Kostet: über zwanzigmal dasselbe Wort im langen Formular, und Screenreader lesen es jedes Mal. Was nötig ist, erkennt man nur daran, dass etwas fehlt.'],
			C: ['Satz oben und Sternchen', 'Gut: Der Satz sagt gleich, wie wenig nötig ist. Er steht so ähnlich schon im leeren Regal.', 'Kostet: eine Zeile mehr am Anfang. Weiter unten muss man das Sternchen noch kennen, und Screenreader lesen nur „Stern“.'] } }
];
const SUM = ['<b>Niedrige Fenster: A.</b> Es ist die einzige Lösung, bei der nie etwas über einem Spiel liegt, und die mit dem wenigsten Code. Wer quer oft sucht, ist mit B besser dran.', '<b>Sehr große Schrift: A.</b> Wer die Schrift so groß stellt, braucht die Wörter. Die höhere Leiste sehen nur diese Leute.', '<b>Pflichtfelder: A.</b> Die wenigen nötigen Felder zu nennen ist kürzer als alle anderen, und das Wort erklärt sich selbst.'];
const state = { lang: 'de', theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', bars: { size: 0, view: 'games' }, text: { size: 0, view: 'games' }, marks: { size: 0, view: 'game' } };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const source = (p, v) => { const d = { point: p.id, variant: v, view: state[p.id].view, lang: state.lang };
	return `<!doctype html><html lang="${d.lang}" data-point="${d.point}" data-variant="${v}" data-theme="${state.theme}"${p.zoom ? ` style="font-size:${p.zoom}%"` : ''}><head><meta charset="utf-8"><title>Boardrobe</title><style>${CSS}</style></head><body><script>window.DRAFT=${JSON.stringify(d)}<\/script><script type="module">${APP}<\/script></body></html>`; };
/* A frame of this size, made smaller where the page is narrower. */
function fit(box) { const f = $('iframe', box); if (!f) return; if (box.classList.contains('fill')) { f.style.cssText = 'width:100%;height:100%'; return; }
	const [w, h] = box.dataset.size.split('x').map(Number), s = Math.min(1, (box.parentElement.clientWidth - 2) / w, box.dataset.room ? (box.parentElement.clientHeight - 2) / h : 1); f.style.cssText = `width:${w}px;height:${h}px;transform:scale(${s})`; box.style.width = w * s + 2 + 'px'; box.style.height = h * s + 2 + 'px'; }
function load(box, p, v) { const f = document.createElement('iframe'); f.title = `${p.title}, ${p.cards[v][0]}`; f.srcdoc = source(p, v); box.replaceChildren(f); fit(box); }
const near = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; near.unobserve(e.target); const { point, variant } = e.target.dataset; load(e.target, POINTS.find((p) => p.id === point), variant); }), { rootMargin: '500px' });
const sizeFit = new ResizeObserver((es) => es.forEach((e) => $$('.fit', e.target).forEach(fit)));
const option = (p, key, value, label) => `<button data-point="${p.id}" data-key="${key}" data-value="${value}" aria-pressed="${String(state[p.id][key]) === String(value)}">${label}</button>`;
function cards(p) { const [w, h] = p.sizes[state[p.id].size], el = $(`#${p.id} .cards`); el.style.setProperty('--w', w);
	el.innerHTML = Object.entries(p.cards).map(([v, [name, ...texts]]) => `<article class="card"><header><h3>${v === 'today' ? '' : v + ': '}${name}</h3>${v === p.pick ? '<span class="tag">Empfehlung</span>' : ''}<button class="open" data-open="${p.id}" data-variant="${v}" aria-label="Groß öffnen: ${name}">Groß öffnen</button></header><div class="fit" data-point="${p.id}" data-variant="${v}" data-size="${w}x${h}"><iframe hidden title=""></iframe></div>${texts.map((x) => `<p>${x.replace(/^(Gut|Kostet):/, '<b>$1:</b>')}</p>`).join('')}</article>`).join('');
	$$('.fit', el).forEach((b) => { fit(b); near.observe(b); }); sizeFit.observe(el); }
function draw() { $('#points').innerHTML = POINTS.map((p) => `<section class="point" id="${p.id}"><h2>${p.title}</h2><p class="what">${p.what}</p><p class="all">${p.all}</p><div class="tools"><div><p id="${p.id}-size">Fenster</p><span class="set" role="group" aria-labelledby="${p.id}-size">${p.sizes.map(([, , l], n) => option(p, 'size', n, l)).join('')}</span></div>${p.views ? `<div><p id="${p.id}-view">Ansicht</p><span class="set" role="group" aria-labelledby="${p.id}-view">${p.views.map(([k, l]) => option(p, 'view', k, l)).join('')}</span></div>` : ''}</div><div class="cards"></div></section>`).join(''); POINTS.forEach(cards); $('#sum').innerHTML = SUM.map((s) => `<li>${s}</li>`).join(''); }
function paint() { document.documentElement.dataset.theme = state.theme; $$('[data-theme-to]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.themeTo === state.theme)); $$('[data-lang-to]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.langTo === state.lang)); $$('iframe').forEach((f) => { const d = f.contentDocument?.documentElement; if (d?.dataset.point) d.dataset.theme = state.theme; }); }
/* One draft alone: a phone shows it in its own window size, a large screen in the size that was chosen. */
let opener;
function big(p, v) { const el = $('#big'), phone = Math.min(innerWidth, innerHeight) <= 500, [w, h] = p.sizes[state[p.id].size]; el.hidden = false; document.body.classList.add('locked'); $('#page').inert = $('.bar').inert = true;
	el.innerHTML = `<div class="side">${Object.keys(p.cards).map((k) => `<button data-open="${p.id}" data-variant="${k}" aria-pressed="${k === v}">${k === 'today' ? 'Heute' : k}</button>`).join('')}<button class="x" data-close aria-label="Schließen">✕</button></div><div class="stage"><div class="fit${phone ? ' fill' : ''}" data-room="1" data-size="${w}x${h}"></div></div>`; load($('.fit', el), p, v); $('[aria-pressed=true]', el).focus(); }
function shut() { const el = $('#big'); if (el.hidden) return; el.hidden = true; el.innerHTML = ''; document.body.classList.remove('locked'); $('#page').inert = $('.bar').inert = false; opener?.focus({ preventScroll: true }); }
document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
	if (d.themeTo) { state.theme = d.themeTo; paint(); }
	if (d.langTo && d.langTo !== state.lang) { state.lang = d.langTo; paint(); POINTS.forEach(cards); }
	if (d.key) { state[d.point][d.key] = d.key === 'size' ? Number(d.value) : d.value; $$(`#${d.point} [data-key=${d.key}]`).forEach((x) => x.setAttribute('aria-pressed', x === b)); cards(POINTS.find((p) => p.id === d.point)); }
	if (d.open) { if ($('#big').hidden) opener = b; big(POINTS.find((p) => p.id === d.open), d.variant); }
	if ('close' in d) shut(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') shut(); }); addEventListener('resize', () => $$('#big .fit').forEach(fit));
draw(); paint();
