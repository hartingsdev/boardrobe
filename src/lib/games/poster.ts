// Das gezeichnete Plakat eines Spiels. Reine Logik, läuft auch im Browser: nichts aus `src/lib/server`
// und keine Node-Module einbinden.
import { SCENES, type Random } from '#lib/games/scenes.js';
import { MOTIFS, textKey, type Game, type MotifName } from '#lib/games/types.js';

/** Ein Farbsatz: fünf Farben der Szene und die Farben für Schrift und Knopf auf einer Fläche im Himmel. */
export interface Palette {
	sky: string;
	accent: string;
	middle: string;
	dark: string;
	light: string;
	/** Schrift auf `sky`. */
	ink: string;
	button: string;
	onButton: string;
}

/** Was ein gezeichnetes Plakat bestimmt. */
export type PosterSource = Pick<Game, 'id' | 'title' | 'motif' | 'tags' | 'color'>;

/** Was das Bild eines Spiels bestimmt: sein eigenes oder das Plakat. */
export type PosterGame = PosterSource & Pick<Game, 'imageId'>;

/** Nur diese Angaben, damit Listen nicht das ganze Spiel zum Browser schicken. */
export const posterOf = ({ id, title, motif, tags, color, imageId }: PosterGame): PosterGame => ({
	id,
	title,
	motif,
	tags,
	color,
	imageId
});

/** Die acht Farbsätze; `color` eines Spiels zählt sie ab 1. */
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

/** Zu jedem Motiv sein Farbsatz (Stelle in `PALETTES`), wenn keine Farbe gewählt ist. */
const MOTIF_PALETTES: Record<MotifName, number> = {
	berge: 1,
	vogel: 0,
	planet: 3,
	mars: 3,
	fliesen: 1,
	fabrik: 2,
	burg: 4,
	insel: 6,
	agenten: 5,
	pyramide: 2,
	krone: 6,
	baum: 5,
	wuerfel: 0,
	stift: 7,
	figuren: 7,
	globus: 3,
	kessel: 2,
	feld: 4,
	mond: 3,
	edelstein: 7,
	zug: 1
};

/** Anfang eines Schlagworts und die Szene dazu, wenn kein Motiv gesetzt ist. */
const KINDS: [start: string, scene: MotifName][] = [
	['lege', 'fliesen'],
	['plättchen', 'fliesen'],
	['karten', 'krone'],
	['stich', 'mond'],
	['koop', 'globus'],
	['aufbau', 'insel'],
	['wort', 'stift'],
	['wirtschaft', 'fabrik'],
	['würfel', 'wuerfel'],
	['strategie', 'feld'],
	['glück', 'kessel']
];

/** Die Szene eines Spiels: sein Motiv, sonst die zum ersten bekannten Schlagwort, sonst Figuren. */
export function sceneOf(game: Pick<Game, 'motif' | 'tags'>): MotifName {
	if (game.motif) return game.motif;
	for (const tag of game.tags) {
		const key = textKey(tag);
		const kind = KINDS.find(([start]) => key.startsWith(start));
		if (kind) return kind[1];
	}
	return 'figuren';
}

/** Der Farbsatz eines Spiels: der gewählte, sonst der seines Motivs, sonst ein fester nach der Nummer. */
export function paletteOf(game: Pick<Game, 'id' | 'motif' | 'color'>): Palette {
	if (game.color !== null) return PALETTES[game.color - 1];
	return PALETTES[game.motif ? MOTIF_PALETTES[game.motif] : game.id % PALETTES.length];
}

/** Zufallszahlen, die nur vom Text abhängen: derselbe Text ergibt immer dieselbe Folge. */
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
 * Das Plakat als vollständiges SVG, für dasselbe Spiel immer dasselbe. Es darf ungeprüft ins HTML: Es
 * besteht nur aus festen Zeichnungen, Farben und Zahlen. Der Titel bestimmt allein die Zufallszahlen,
 * die Schlagwörter nur, welche der Szenen es ist; beider Text kommt nicht vor.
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
 * Die Farben eines Plakats als Ersatz für die Farben des Themes: In einem Bereich mit diesen Variablen
 * erscheinen alle Bausteine in den Farben des Spiels. Rot wäre auf den meisten dieser Flächen nicht lesbar,
 * darum stehen Fehler und Gefährliches in der Schriftfarbe; was gemeint ist, sagt der Text.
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

/** `posterTheme` als Wert für ein `style`-Attribut; enthält nur feste Werte. */
export const posterStyle = (game: Pick<Game, 'id' | 'motif' | 'color'>): string =>
	Object.entries(posterTheme(game))
		.map(([name, value]) => `${name}:${value};`)
		.join('');

/** Der Kopf eines Formulars: in den Farben des Spiels, ohne eines in der Fläche der Bausteine. */
export const headerStyle = (game: Pick<Game, 'id' | 'motif' | 'color'> | undefined): string =>
	game ? posterStyle(game) : '--bg:var(--surface);';

/** Ein Plakat, das zu keinem Spiel gehört: als Schmuck, etwa wo noch nichts steht. */
export const samplePoster = (motif: MotifName): PosterSource => ({
	id: -1 - MOTIFS.indexOf(motif),
	title: motif,
	motif,
	tags: [],
	color: null
});

/** Stehen für Plakate, die eine kleine Sammlung noch nicht hat. */
const SAMPLES = (['vogel', 'pyramide', 'kessel'] as const).map(samplePoster);

/**
 * Drei Plakate als Schmuck: aus der Sammlung, möglichst mit verschiedenen Szenen und Farben. Hat sie weniger
 * als drei Spiele, füllen feste Beispiele auf.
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
