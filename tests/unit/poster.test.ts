import { describe, expect, it, test } from 'vitest';
import { featuredPosters, paletteOf, PALETTES, posterStyle, posterSvg, samplePoster } from '#lib/games/poster.js';
import { sceneOf } from '#lib/shared/poster-source.js';
import { posterOf } from '#lib/shared/poster-source.js';
import { SCENES } from '#lib/games/scenes.js';
import { MOTIFS, type Game, type MotifName } from '#lib/shared/types.js';

type Poster = Pick<Game, 'id' | 'title' | 'motif' | 'categories' | 'tags' | 'color'>;
const game = (over: Partial<Poster> = {}): Poster => ({
	id: 1,
	title: 'Azul',
	motif: null,
	categories: [],
	tags: [],
	color: null,
	...over
});

describe('sceneOf', () => {
	it('takes the motif that is set, even if a category says something else', () => {
		expect(sceneOf({ motif: 'mars', tags: [], categories: ['Card game'] })).toBe('mars');
	});

	it.each([
		['Tile-laying', 'tiles'],
		['Tiles', 'tiles'],
		['Card game', 'crown'],
		['Trick-taking', 'moon'],
		['Cooperative', 'globe'],
		['Co-op', 'globe'],
		['Building game', 'island'],
		['Word game', 'pencil'],
		['Economic game', 'factory'],
		['Dice game', 'dice'],
		['Strategy game', 'field'],
		['Luck', 'cauldron'],
		['Push your luck', 'cauldron'],
		['Push-your-luck', 'cauldron'],
		['Game of chance', 'cauldron']
	])('without a motif shows for %s the scene %s', (category, scene) => {
		expect(sceneOf({ motif: null, tags: [], categories: [category] })).toBe(scene);
	});

	it.each([
		['Legespiel', 'tiles'],
		['Plättchen legen', 'tiles'],
		['Kartenspiel', 'crown'],
		['Stichspiel', 'moon'],
		['Kooperativ', 'globe'],
		['Koop', 'globe'],
		['Aufbauspiel', 'island'],
		['Wortspiel', 'pencil'],
		['Wirtschaftsspiel', 'factory'],
		['Würfelspiel', 'dice'],
		['Strategiespiel', 'field'],
		['Glücksspiel', 'cauldron']
	])('also knows the German category %s and shows the scene %s', (category, scene) => {
		expect(sceneOf({ motif: null, tags: [], categories: [category] })).toBe(scene);
	});

	it('follows the tags before the categories', () => {
		expect(sceneOf({ motif: null, tags: ['New', 'Dice'], categories: ['Strategy'] })).toBe('dice');
		expect(sceneOf({ motif: null, tags: ['New'], categories: ['Strategy'] })).toBe('field');
	});

	it('follows the first known category, at the beginning of the word and regardless of case', () => {
		expect(sceneOf({ motif: null, tags: [], categories: ['Family', '  DICE ', 'Card game'] })).toBe('dice');
		expect(sceneOf({ motif: null, tags: [], categories: ['Familie', '  WÜRFELN ', 'Card game'] })).toBe('dice');
		expect(sceneOf({ motif: null, tags: [], categories: ['Trading cards'] })).toBe('meeples');
	});

	it('otherwise shows meeples', () => {
		expect(sceneOf({ motif: null, tags: [], categories: [] })).toBe('meeples');
		expect(sceneOf({ motif: null, tags: [], categories: ['Family'] })).toBe('meeples');
	});
});

describe('paletteOf', () => {
	it('takes the chosen colour first', () => {
		for (let color = 1; color <= 8; color++) {
			expect(paletteOf({ id: 3, motif: 'train', color })).toBe(PALETTES[color - 1]);
		}
	});

	it('otherwise takes the colour of the motif that is set', () => {
		const expected: Record<MotifName, number> = {
			mountains: 1, bird: 0, planet: 3, mars: 3, tiles: 1, factory: 2, castle: 4,
			island: 6, agents: 5, pyramid: 2, crown: 6, tree: 5, dice: 0, pencil: 7,
			meeples: 7, globe: 3, cauldron: 2, field: 4, moon: 3, gem: 7, train: 1
		};
		for (const motif of MOTIFS) {
			expect(paletteOf({ id: 5, motif, color: null }), motif).toBe(PALETTES[expected[motif]]);
		}
	});

	it('otherwise goes by the number, always the same', () => {
		const palettes = Array.from({ length: 8 }, (_, id) => paletteOf({ id, motif: null, color: null }));
		expect(new Set(palettes).size).toBe(8);
		expect(paletteOf({ id: 12, motif: null, color: null })).toBe(palettes[4]);
	});
});

describe('posterSvg', () => {
	it('always draws the same game the same way and a different title differently', () => {
		const planet = game({ motif: 'planet' });
		expect(posterSvg(planet)).toBe(posterSvg({ ...planet }));
		expect(posterSvg(planet)).not.toBe(posterSvg({ ...planet, title: 'Catan' }));
	});

	it('returns a complete SVG, hidden from screen readers, in the sky colour of the palette', () => {
		const svg = posterSvg(game({ color: 2 }));
		expect(svg).toMatch(/^<svg viewBox="0 0 300 400" [^>]*aria-hidden="true">/);
		expect(svg).toMatch(/<\/svg>$/);
		expect(svg).toContain(`fill="${PALETTES[1].sky}"`);
	});

	it('has a scene of its own for every motif', () => {
		expect(Object.keys(SCENES).sort()).toEqual([...MOTIFS].sort());
		expect(new Set(MOTIFS.map((motif) => posterSvg(game({ motif, color: 1 })))).size).toBe(MOTIFS.length);
	});

	it.each(MOTIFS)('scene %s contains only valid values and only shapes in all eight palettes', (motif) => {
		for (let color = 1; color <= 8; color++) {
			for (const title of ['Azul', 'Catan', '', '🎲 Würfel']) {
				const svg = posterSvg(game({ motif, color, title }));
				expect(svg).not.toMatch(/NaN|undefined|null|Infinity|\[object/);
				// Only these elements; each one is closed. No ids that could occur twice on a page.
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

	it('takes over neither title nor categories', () => {
		const evil = '"><script>alert(1)</script>';
		for (const motif of [...MOTIFS, null]) {
			const svg = posterSvg(game({ motif, title: evil, categories: [evil, `Tile${evil}`] }));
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

test('there are eight palettes, and their text is legible', () => {
	expect(PALETTES).toHaveLength(8);
	for (const { sky, ink, button, onButton } of PALETTES) {
		expect(contrast(ink, sky), sky).toBeGreaterThanOrEqual(4.5);
		expect(contrast(onButton, button), sky).toBeGreaterThanOrEqual(4.5);
	}
});

test('posterStyle sets the colours of the poster as variables for an area of the page', () => {
	const style = posterStyle({ id: 1, motif: 'cauldron', color: null });
	expect(style).toContain(`--bg:${PALETTES[2].sky};`);
	expect(style).toContain(`--ink:${PALETTES[2].ink};`);
	expect(style).not.toMatch(/undefined|["<>]/);
});

describe('featuredPosters', () => {
	const scenes = (games: Poster[]) => featuredPosters(games).map(sceneOf);

	it('takes three games with different scenes and colours, in their order', () => {
		const games = [
			game({ id: 1, motif: 'planet' }),
			game({ id: 2, motif: 'planet' }),
			// Same palette as the planet
			game({ id: 3, motif: 'mars' }),
			game({ id: 4, motif: 'castle' }),
			game({ id: 5, motif: 'cauldron' }),
			game({ id: 6, motif: 'crown' })
		];
		expect(featuredPosters(games)).toEqual([games[0], games[3], games[4]]);
	});

	it('takes the same scenes if the collection has nothing else', () => {
		const games = [1, 2, 3, 4].map((id) => game({ id, motif: 'train' }));
		expect(featuredPosters(games)).toEqual(games.slice(0, 3));
	});

	it('fills small collections with fixed sample scenes without repeating a scene', () => {
		expect(scenes([])).toEqual(['bird', 'pyramid', 'cauldron']);
		expect(scenes([game({ motif: 'cauldron' })])).toEqual(['cauldron', 'bird', 'pyramid']);
		const two = scenes([game({ motif: 'bird' }), game({ id: 2, motif: 'castle' })]);
		expect(two).toEqual(['bird', 'castle', 'pyramid']);
	});
});

describe('posterOf', () => {
	it('takes only what determines the picture of a game', () => {
		const look = { ...game({ motif: 'train', color: 3 }), imageId: 'abc' };
		expect(posterOf({ ...look, note: 'secret', playedBefore: true } as unknown as Game)).toEqual(look);
	});
});

test('sample posters show their motif in its colours and belong to no game', () => {
	const sample = samplePoster('agents');
	expect(sceneOf(sample)).toBe('agents');
	expect(sample.id).toBeLessThan(0);
	expect(paletteOf(sample)).toBe(PALETTES[5]);
});
