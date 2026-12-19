// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import { textKey, type Game } from '#lib/games/types.js';

/** Linienzeichnungen je Spielart auf 80 x 40, feste SVG-Elemente ohne Rahmen. */
const MOTIFS = {
	tiles: '<path d="M4 4h14v14H4zM22 4h14v14H22zM22 22h14v14H22zM40 22h14v14H40zM58 4h14v14H58zM58 22h14v14H58z"/>',
	cards: '<g><rect x="12" y="6" width="20" height="30" rx="3" transform="rotate(-18 22 36)"/><rect x="28" y="4" width="20" height="30" rx="3"/><rect x="44" y="6" width="20" height="30" rx="3" transform="rotate(18 54 36)"/></g>',
	circles: '<circle cx="24" cy="20" r="13"/><circle cx="40" cy="20" r="13"/><circle cx="56" cy="20" r="13"/>',
	hexagons: '<path d="M20 4l12 7v14l-12 7-12-7V11zM44 4l12 7v14l-12 7-12-7V11zM68 4l12 7v14l-12 7-12-7V11z"/>',
	bubbles: '<path d="M6 5h32v20H20l-8 8v-8H6zM46 12h28v18h-5v7l-7-7H46z"/>',
	bars: '<path d="M6 36V24h12v12zM24 36V16h12v20zM42 36V20h12v16zM60 36V6h12v30z"/>',
	dice: '<path d="M8 8h24v24H8zM44 8h24v24H44z"/><circle cx="20" cy="20" r="3"/><circle cx="50" cy="14" r="3"/><circle cx="62" cy="26" r="3"/>',
	flags: '<path d="M10 38V4l22 8-22 8M42 38V4l22 8-22 8"/>',
	flasks: '<path d="M14 4h12M17 4v10L8 34h24l-9-20V4M54 4h12M57 4v10l-9 20h24l-9-20V4"/>'
} as const;

/** Anfang eines Schlagworts und das Motiv dazu. */
const KINDS: [string, keyof typeof MOTIFS][] = [
	['lege', 'tiles'],
	['plättchen', 'tiles'],
	['karten', 'cards'],
	['stich', 'cards'],
	['koop', 'circles'],
	['aufbau', 'hexagons'],
	['wort', 'bubbles'],
	['wirtschaft', 'bars'],
	['würfel', 'dice'],
	['strategie', 'flags'],
	['glück', 'flasks']
];

/**
 * Das Motiv zum ersten Schlagwort, das eine bekannte Spielart nennt, sonst Plättchen. Das Ergebnis
 * ist immer eine der festen Zeichnungen oben und nie Text aus den Schlagwörtern; nur darum darf es
 * ungeprüft ins HTML.
 */
export function motifFor(tags: string[]): string {
	for (const tag of tags) {
		const key = textKey(tag);
		const kind = KINDS.find(([start]) => key.startsWith(start));
		if (kind) return MOTIFS[kind[1]];
	}
	return MOTIFS.tiles;
}

/**
 * Zu jeder Plakatfarbe (1 bis 8) die ähnlichste der sechs Schachtelfarben. Übergang, bis die Plakate die
 * Schachteln ablösen; die Umkehrung von migrations/0003, damit vorhandene Schachteln ihre Farbe behalten.
 */
const BOX_COLORS = [2, 4, 1, 4, 3, 1, 6, 5];

/** Nummer der Schachtelfarbe, 1 bis 6: nach der gewählten Farbe, sonst eine feste nach der Nummer des Spiels. */
export function boxColor(game: Pick<Game, 'id' | 'color'>): number {
	return game.color === null ? (game.id % 6) + 1 : BOX_COLORS[game.color - 1];
}
