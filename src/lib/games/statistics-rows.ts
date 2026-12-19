// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.
import { paletteOf } from '#lib/games/poster.js';
import type { Game } from '#lib/games/types.js';

/** Eine Zeile einer Statistik: Platz, Titel, Wert und ein Balken dazu. */
export interface RankRow {
	id: number;
	title: string;
	rank: number | null;
	value: string;
	/** Länge des Balkens in Prozent, im Verhältnis zum größten Wert der Liste. */
	share: number;
}

/** Ein Spiel ohne eingetragene Partie. */
export interface OpenRow {
	id: number;
	title: string;
	/** Farbe seines Plakats. */
	color: string;
	playedBefore: boolean | null;
}

/** Was die Zeilen aus `Statistics` brauchen. */
interface Source {
	mostPlayed: { game: Game; count: number; rank: number }[];
	longestAgo: { game: Game; days: number; rank: number }[];
	neverPlayed: Game[];
	noPlayYet: Game[];
}

const basics = (game: Game) => ({ id: game.id, title: game.title });
const daysText = (days: number) => (days === 0 ? 'heute' : days === 1 ? '1 Tag' : `${days} Tage`);

/** Die Statistik als Zeilen zum Anzeigen; `nie` und `offen` haben keinen Platz und keinen Wert. */
export function statisticsRows({ mostPlayed, longestAgo, neverPlayed, noPlayYet }: Source) {
	const most = Math.max(1, ...mostPlayed.map(({ count }) => count));
	const longest = Math.max(1, ...longestAgo.map(({ days }) => days));
	return {
		oft: mostPlayed.map(
			({ game, count, rank }): RankRow => ({
				...basics(game),
				rank,
				value: `${count}-mal`,
				share: (count * 100) / most
			})
		),
		lange: longestAgo.map(
			({ game, days, rank }): RankRow => ({
				...basics(game),
				rank,
				value: daysText(days),
				share: (days * 100) / longest
			})
		),
		nie: neverPlayed.map((game): RankRow => ({ ...basics(game), rank: null, value: '', share: 0 })),
		offen: noPlayYet.map(
			(game): OpenRow => ({
				...basics(game),
				color: paletteOf(game).sky,
				playedBefore: game.playedBefore
			})
		)
	};
}

/**
 * Die Auswahl ohne Nummern, die nicht mehr in der Liste der offenen Spiele stehen (etwa weil das Spiel inzwischen
 * eine Partie hat, archiviert ist oder die Liste zu einem anderen Konto gehört): Sie sollen nicht mitgesendet
 * und nicht mitgezählt werden. Fehlt nichts, kommt dieselbe Liste zurück, damit sich nichts neu zeichnet.
 */
export function keepListed(selected: number[], rows: { id: number }[]): number[] {
	const listed = new Set(rows.map(({ id }) => id));
	return selected.every((id) => listed.has(id)) ? selected : selected.filter((id) => listed.has(id));
}
