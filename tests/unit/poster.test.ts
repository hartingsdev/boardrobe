import { describe, expect, it, test } from 'vitest';
import { featuredPosters, paletteOf, PALETTES, posterOf, posterStyle, posterSvg, samplePoster, sceneOf } from '#lib/games/poster.js';
import { SCENES } from '#lib/games/scenes.js';
import { MOTIFS, type Game, type MotifName } from '#lib/games/types.js';

type Poster = Pick<Game, 'id' | 'title' | 'motif' | 'tags' | 'color'>;
const game = (over: Partial<Poster> = {}): Poster => ({
	id: 1,
	title: 'Azul',
	motif: null,
	tags: [],
	color: null,
	...over
});

describe('sceneOf', () => {
	it('nimmt das gesetzte Motiv, auch wenn ein Schlagwort etwas anderes sagt', () => {
		expect(sceneOf({ motif: 'mars', tags: ['Kartenspiel'] })).toBe('mars');
	});

	it.each([
		['Legespiel', 'fliesen'],
		['Plättchen legen', 'fliesen'],
		['Kartenspiel', 'krone'],
		['Stichspiel', 'mond'],
		['Kooperativ', 'globus'],
		['Koop', 'globus'],
		['Aufbauspiel', 'insel'],
		['Wortspiel', 'stift'],
		['Wirtschaftsspiel', 'fabrik'],
		['Würfelspiel', 'wuerfel'],
		['Strategiespiel', 'feld'],
		['Glücksspiel', 'kessel']
	])('zeigt ohne Motiv für %s die Szene %s', (tag, scene) => {
		expect(sceneOf({ motif: null, tags: [tag] })).toBe(scene);
	});

	it('richtet sich nach dem ersten bekannten Schlagwort, am Wortanfang und ohne Groß- und Kleinschreibung', () => {
		expect(sceneOf({ motif: null, tags: ['Familie', '  WÜRFELN ', 'Kartenspiel'] })).toBe('wuerfel');
		expect(sceneOf({ motif: null, tags: ['Sammelkarten'] })).toBe('figuren');
	});

	it('zeigt sonst Figuren', () => {
		expect(sceneOf({ motif: null, tags: [] })).toBe('figuren');
		expect(sceneOf({ motif: null, tags: ['Familie'] })).toBe('figuren');
	});
});

describe('paletteOf', () => {
	it('nimmt zuerst die gewählte Farbe', () => {
		for (let color = 1; color <= 8; color++) {
			expect(paletteOf({ id: 3, motif: 'zug', color })).toBe(PALETTES[color - 1]);
		}
	});

	it('nimmt sonst die Farbe des gesetzten Motivs', () => {
		const expected: Record<MotifName, number> = {
			berge: 1, vogel: 0, planet: 3, mars: 3, fliesen: 1, fabrik: 2, burg: 4,
			insel: 6, agenten: 5, pyramide: 2, krone: 6, baum: 5, wuerfel: 0, stift: 7,
			figuren: 7, globus: 3, kessel: 2, feld: 4, mond: 3, edelstein: 7, zug: 1
		};
		for (const motif of MOTIFS) {
			expect(paletteOf({ id: 5, motif, color: null }), motif).toBe(PALETTES[expected[motif]]);
		}
	});

	it('richtet sich sonst fest nach der Nummer', () => {
		const palettes = Array.from({ length: 8 }, (_, id) => paletteOf({ id, motif: null, color: null }));
		expect(new Set(palettes).size).toBe(8);
		expect(paletteOf({ id: 12, motif: null, color: null })).toBe(palettes[4]);
	});
});

describe('posterSvg', () => {
	it('zeichnet dasselbe Spiel immer gleich und einen anderen Titel anders', () => {
		const planet = game({ motif: 'planet' });
		expect(posterSvg(planet)).toBe(posterSvg({ ...planet }));
		expect(posterSvg(planet)).not.toBe(posterSvg({ ...planet, title: 'Catan' }));
	});

	it('liefert ein vollständiges, für Vorleseprogramme verborgenes SVG im Himmel des Farbsatzes', () => {
		const svg = posterSvg(game({ color: 2 }));
		expect(svg).toMatch(/^<svg viewBox="0 0 300 400" [^>]*aria-hidden="true">/);
		expect(svg).toMatch(/<\/svg>$/);
		expect(svg).toContain(`fill="${PALETTES[1].sky}"`);
	});

	it('hat für jedes Motiv eine eigene Szene', () => {
		expect(Object.keys(SCENES).sort()).toEqual([...MOTIFS].sort());
		expect(new Set(MOTIFS.map((motif) => posterSvg(game({ motif, color: 1 })))).size).toBe(MOTIFS.length);
	});

	it.each(MOTIFS)('Szene %s enthält in allen acht Farbsätzen nur gültige Werte und nur Formen', (motif) => {
		for (let color = 1; color <= 8; color++) {
			for (const title of ['Azul', 'Catan', '', '🎲 Würfel']) {
				const svg = posterSvg(game({ motif, color, title }));
				expect(svg).not.toMatch(/NaN|undefined|null|Infinity|\[object/);
				// Nur diese Elemente; jedes ist geschlossen. Keine Kennungen, die sich auf einer Seite doppeln könnten.
				const open: string[] = [];
				for (const [, slash, name, self] of svg.matchAll(/<(\/?)([a-z]+)[^<>]*?(\/?)>/g)) {
					expect(['svg', 'g', 'path', 'circle', 'ellipse', 'rect']).toContain(name);
					if (slash) expect(open.pop()).toBe(name);
					else if (!self) open.push(name!);
				}
				expect(open).toEqual([]);
				expect(svg).not.toMatch(/\s(?:id|on\w+|href|style)=/);
			}
		}
	});

	it('übernimmt weder Titel noch Schlagwörter', () => {
		const evil = '"><script>alert(1)</script>';
		for (const motif of [...MOTIFS, null]) {
			const svg = posterSvg(game({ motif, title: evil, tags: [evil, `Legespiel${evil}`] }));
			expect(svg).not.toMatch(/script|alert/);
		}
	});
});

function luminance(hex: string): number {
	expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
	const [r, g, b] = [1, 3, 5]
		.map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
		.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi! + 0.05) / (lo! + 0.05);
}

test('es gibt acht Farbsätze, und ihre Schrift ist lesbar', () => {
	expect(PALETTES).toHaveLength(8);
	for (const { sky, ink, button, onButton } of PALETTES) {
		expect(contrast(ink, sky), sky).toBeGreaterThanOrEqual(4.5);
		expect(contrast(onButton, button), sky).toBeGreaterThanOrEqual(4.5);
	}
});

test('posterStyle setzt die Farben des Plakats als Variablen für einen Bereich der Seite', () => {
	const style = posterStyle({ id: 1, motif: 'kessel', color: null });
	expect(style).toContain(`--bg:${PALETTES[2].sky};`);
	expect(style).toContain(`--ink:${PALETTES[2].ink};`);
	expect(style).not.toMatch(/undefined|["<>]/);
});

describe('featuredPosters', () => {
	const scenes = (games: Poster[]) => featuredPosters(games).map(sceneOf);

	it('nimmt drei Spiele mit verschiedenen Szenen und Farben, in ihrer Reihenfolge', () => {
		const games = [
			game({ id: 1, motif: 'planet' }),
			game({ id: 2, motif: 'planet' }),
			// Gleicher Farbsatz wie der Planet
			game({ id: 3, motif: 'mars' }),
			game({ id: 4, motif: 'burg' }),
			game({ id: 5, motif: 'kessel' }),
			game({ id: 6, motif: 'krone' })
		];
		expect(featuredPosters(games)).toEqual([games[0], games[3], games[4]]);
	});

	it('nimmt gleiche Szenen, wenn die Sammlung nichts anderes hat', () => {
		const games = [1, 2, 3, 4].map((id) => game({ id, motif: 'zug' }));
		expect(featuredPosters(games)).toEqual(games.slice(0, 3));
	});

	it('füllt kleine Sammlungen mit festen Beispielszenen auf, ohne eine Szene zu wiederholen', () => {
		expect(scenes([])).toEqual(['vogel', 'pyramide', 'kessel']);
		expect(scenes([game({ motif: 'kessel' })])).toEqual(['kessel', 'vogel', 'pyramide']);
		const two = scenes([game({ motif: 'vogel' }), game({ id: 2, motif: 'burg' })]);
		expect(two).toEqual(['vogel', 'burg', 'pyramide']);
	});
});

describe('posterOf', () => {
	it('nimmt nur, was das Bild eines Spiels bestimmt', () => {
		const look = { ...game({ motif: 'zug', color: 3 }), imageId: 'abc' };
		expect(posterOf({ ...look, note: 'geheim', playedBefore: true } as unknown as Game)).toEqual(look);
	});
});

test('Beispielplakate zeigen ihr Motiv in dessen Farben und gehören zu keinem Spiel', () => {
	const sample = samplePoster('agenten');
	expect(sceneOf(sample)).toBe('agenten');
	expect(sample.id).toBeLessThan(0);
	expect(paletteOf(sample)).toBe(PALETTES[5]);
});
