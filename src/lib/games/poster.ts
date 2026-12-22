// The drawn poster of a game. Pure logic, also runs in the browser: import nothing from `src/lib/server`
// and no Node modules.
import { SCENES, type Random } from '#lib/games/scenes.js';
import { colorOf, sceneOf, type PosterSource } from '#lib/shared/poster-source.js';
import { MOTIFS, type Game, type MotifName } from '#lib/shared/types.js';

/** A palette: five colours of the scene and the colours for text and button on an area in the sky colour. */
export interface Palette {
	sky: string;
	accent: string;
	middle: string;
	dark: string;
	light: string;
	/** Text on `sky`. */
	ink: string;
	button: string;
	onButton: string;
}

/** The eight palettes; `color` of a game counts them from 1. */
export const PALETTES: readonly Palette[] = [
	{ sky: '#FFCF5C', accent: '#E8503F', middle: '#1F7A8C', dark: '#10304A', light: '#FFF6DF', ink: '#10304A', button: '#10304A', onButton: '#ffffff' },
	{ sky: '#B9E1F3', accent: '#F2545B', middle: '#2E8B6F', dark: '#15304C', light: '#FFFFFF', ink: '#15304C', button: '#15304C', onButton: '#ffffff' },
	{ sky: '#FF9166', accent: '#FFD761', middle: '#A3305A', dark: '#36123F', light: '#FFF0DC', ink: '#36123F', button: '#36123F', onButton: '#ffffff' },
	{ sky: '#1D3170', accent: '#FF7563', middle: '#4E7BE0', dark: '#0C1738', light: '#FFE9A8', ink: '#FFE9A8', button: '#FFE9A8', onButton: '#0C1738' },
	{ sky: '#C5E39F', accent: '#FF7B3D', middle: '#2F8056', dark: '#143A32', light: '#FFFCE6', ink: '#143A32', button: '#143A32', onButton: '#ffffff' },
	{ sky: '#F8BFD2', accent: '#D7263D', middle: '#5B5BD6', dark: '#2A1E5C', light: '#FFFFFF', ink: '#2A1E5C', button: '#2A1E5C', onButton: '#ffffff' },
	{ sky: '#0F5A60', accent: '#FFC145', middle: '#39A59B', dark: '#062C35', light: '#F1FFF4', ink: '#F1FFF4', button: '#FFC145', onButton: '#062C35' },
	{ sky: '#DCCBF7', accent: '#FFB020', middle: '#7A4FC9', dark: '#2C1A54', light: '#FFFFFF', ink: '#2C1A54', button: '#2C1A54', onButton: '#ffffff' }
];

/** The palette of a game, see `colorOf`. */
export const paletteOf = (game: Pick<Game, 'id' | 'motif' | 'color'>): Palette => PALETTES[colorOf(game) - 1];

/** Random numbers that depend only on the text: the same text always gives the same sequence. */
function seeded(text: string): Random {
	let hash = 1779033703;
	for (const char of text) {
		hash = Math.imul(hash ^ char.charCodeAt(0), 3432918353);
		hash = (hash << 13) | (hash >>> 19);
	}
	let state = hash >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * The poster as a complete SVG, always the same for the same game. It may go into the HTML unchecked: it
 * consists only of fixed drawings, colours and numbers. The title only determines the random numbers,
 * tags and categories only which of the scenes it is; the text of neither appears.
 */
export function posterSvg(game: PosterSource): string {
	const palette = paletteOf(game);
	return (
		'<svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
		`<rect width="300" height="400" fill="${palette.sky}"/>` +
		SCENES[sceneOf(game)](seeded(game.title), palette) +
		'</svg>'
	);
}

/**
 * The colours of a poster as a replacement for those of the theme: in an area with these variables all
 * components appear in the colours of the game. Red would not be legible on most of these areas, so
 * errors and dangerous actions are in the text colour; the wording says what is meant.
 */
export function posterTheme(game: Pick<Game, 'id' | 'motif' | 'color'>): Record<string, string> {
	const { sky, ink, button, onButton } = paletteOf(game);
	return {
		'--bg': sky,
		'--surface': 'transparent',
		'--ink': ink,
		'--muted': ink,
		'--line': `color-mix(in srgb, ${ink} 28%, transparent)`,
		'--line-control': ink,
		'--line-button': ink,
		'--action': button,
		'--on-action': onButton,
		'--danger': ink
	};
}

/** `posterTheme` as the value for a `style` attribute; contains only fixed values. */
export const posterStyle = (game: Pick<Game, 'id' | 'motif' | 'color'>): string =>
	Object.entries(posterTheme(game))
		.map(([name, value]) => `${name}:${value};`)
		.join('');

/** The header of a form: in the colours of the game, without one in the surface of the components. */
export const headerStyle = (game: Pick<Game, 'id' | 'motif' | 'color'> | undefined): string =>
	game ? posterStyle(game) : '--bg:var(--surface);';

/** A poster that belongs to no game: as decoration, for example where there is nothing yet. */
export const samplePoster = (motif: MotifName): PosterSource => ({
	id: -1 - MOTIFS.indexOf(motif),
	title: motif,
	motif,
	categories: [],
	tags: [],
	color: null
});

/** Stand in for posters a small collection does not have yet. */
const SAMPLES = (['bird', 'pyramid', 'cauldron'] as const).map(samplePoster);

/**
 * Three posters as decoration: from the collection, with different scenes and colours if possible. If it
 * has fewer than three games, fixed samples fill the gaps.
 */
export function featuredPosters<T extends PosterSource>(games: T[]): (T | PosterSource)[] {
	const chosen: (T | PosterSource)[] = [];
	const add = (candidates: (T | PosterSource)[], fits: (game: T | PosterSource) => boolean) => {
		for (const game of candidates) {
			if (chosen.length < 3 && !chosen.includes(game) && fits(game)) chosen.push(game);
		}
	};
	const newScene = (game: T | PosterSource) => chosen.every((other) => sceneOf(other) !== sceneOf(game));
	const newColor = (game: T | PosterSource) => chosen.every((other) => paletteOf(other) !== paletteOf(game));
	add(games, (game) => newScene(game) && newColor(game));
	add(games, () => true);
	add(SAMPLES, newScene);
	return chosen;
}

/** The picture of the open game and that of a game in the collection, for the motion from one to the other. */
export const openPicture = () => document.querySelector<HTMLElement>('dialog[open] .poster');
export const tilePicture = (id: number | string) => document.querySelector<HTMLElement>(`#game-${id} .poster`);
