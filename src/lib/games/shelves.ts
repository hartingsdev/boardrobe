// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import type { Effective } from '#lib/games/effective.js';
import { rating, type Rating, type Votes } from '#lib/games/rating.js';
import { textKey, type Game } from '#lib/games/types.js';

export interface ShelfGame {
	game: Game;
	eff: Effective;
	votes: Votes | null;
}

export type ShelfKey = 'kurz' | 'mittel' | 'lang' | 'unbekannt';

export interface Shelf {
	key: ShelfKey;
	title: string;
	games: ShelfGame[];
}

export interface ShelfFilter {
	/** Teil des Titels; leer: alle. */
	text: string;
	/** „Wie viele seid ihr?“; `null`: egal. */
	players: number | null;
	/** „Wie viel Zeit habt ihr?“ in Minuten; `null`: egal. */
	minutes: number | null;
	/** Nur Spiele an diesem Standort; `null`: alle. */
	locationId: number | null;
}

const SHELVES: { key: ShelfKey; title: string }[] = [
	{ key: 'kurz', title: 'Bis 30 min' },
	{ key: 'mittel', title: '30 bis 60 min' },
	{ key: 'lang', title: 'Über 1 Stunde' },
	{ key: 'unbekannt', title: 'Angaben fehlen' }
];

/** Maßgeblich ist die längste angegebene Dauer, sonst die kürzeste. */
const duration = ({ eff }: ShelfGame): number | null => eff.maxMinutes ?? eff.minMinutes;

/**
 * `out`: eine bekannte Grenze schließt die Zahl aus. Sonst müssen beide Grenzen bekannt sein
 * (`fits`), andernfalls lässt sich nichts sagen (`unknown`).
 */
function fitsPlayers({ eff }: ShelfGame, players: number): 'fits' | 'out' | 'unknown' {
	const tooFew = eff.maxPlayers !== null && eff.maxPlayers < players;
	const tooMany = eff.minPlayers !== null && eff.minPlayers > players;
	if (tooFew || tooMany) return 'out';
	return eff.minPlayers === null || eff.maxPlayers === null ? 'unknown' : 'fits';
}

/** Bei gewählter Personenzahl: „am besten“ zuerst, „eher nicht“ zuletzt, dazwischen alles andere. */
const RANK: Record<Rating | 'none', number> = { best: 0, recommended: 1, none: 1, not: 2 };

/**
 * Filtert die Spiele und ordnet sie nach Dauer auf Bretter, jeweils alphabetisch (deutsch), bei
 * gewählter Personenzahl zuerst nach Empfehlung. Spiele, deren Dauer oder, bei gewählter
 * Personenzahl, deren Spielerzahl nicht bekannt ist, stehen unter „Angaben fehlen“. Leere Bretter
 * entfallen. Archivierte Spiele filtert die Funktion nicht; wer sie aufruft, übergibt nur Spiele
 * im Regal.
 */
export function buildShelves(games: ShelfGame[], f: ShelfFilter): Shelf[] {
	const text = textKey(f.text);
	const placed: Record<ShelfKey, ShelfGame[]> = { kurz: [], mittel: [], lang: [], unbekannt: [] };

	for (const entry of games) {
		if (text && !textKey(entry.game.title).includes(text)) continue;
		if (f.locationId !== null && entry.game.locationId !== f.locationId) continue;

		let unknown = false;
		if (f.players !== null) {
			const fit = fitsPlayers(entry, f.players);
			if (fit === 'out') continue;
			unknown = fit === 'unknown';
		}
		const minutes = duration(entry);
		if (f.minutes !== null && minutes !== null && minutes > f.minutes) continue;

		if (unknown || minutes === null) placed.unbekannt.push(entry);
		else if (minutes <= 30) placed.kurz.push(entry);
		else if (minutes <= 60) placed.mittel.push(entry);
		else placed.lang.push(entry);
	}

	const collator = new Intl.Collator('de');
	const players = f.players;
	const rank = (entry: ShelfGame) =>
		players === null ? 0 : RANK[rating(entry.votes, players) ?? 'none'];
	return SHELVES.filter(({ key }) => placed[key].length > 0).map(({ key, title }) => ({
		key,
		title,
		games: placed[key].sort(
			(a, b) =>
				rank(a) - rank(b) || collator.compare(a.game.title, b.game.title) || a.game.id - b.game.id
		)
	}));
}
