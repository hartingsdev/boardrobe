// Was REST und MCP gemeinsam brauchen: Eingabeschemata, Kurzformen und kleine Hilfen um die Fachlogik.
// Die Fachlogik selbst prüft jede Eingabe noch einmal; hier steht nur, was beide Schnittstellen
// gleich beschreiben.
import { z } from 'zod';
import { todayInBerlin } from '#lib/games/dates.js';
import { nameSchema, type Game } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, strict } from '#lib/server/domain/errors.js';
import { publicGame } from '#lib/server/domain/games.js';
import { createLocation, listLocations, type LocationSummary } from '#lib/server/domain/locations.js';
import { createPlayer, listPlayers, type Player } from '#lib/server/domain/players.js';
import { countPlays, listPlays, type Play, type PlayQuery } from '#lib/server/domain/plays.js';
import { statistics, type Statistics } from '#lib/server/domain/stats.js';

const recordId = (message: string) => z.number({ error: message }).int(message).positive(message);

export const gameIdSchema = recordId('Wähle ein Spiel.');
export const playIdSchema = recordId('Wähle eine Partie.');
export const locationIdSchema = recordId('Wähle einen Standort.');

/** Body von `POST /locations` und `POST /players`. */
export const nameBodySchema = strict({ name: nameSchema });

/** Body von `POST /games/:id/restore`: ein Standort, falls das Spiel keinen mehr hat. */
export const restoreBodySchema = strict({ locationId: locationIdSchema.optional() });

/**
 * Body von `POST /games/import`: nur die Form des Objekts. Die Fachlogik prüft `dryRun` und `rows`
 * selbst, auch ob sie fehlen, und meldet fehlerhafte Zeilen einzeln, statt den ganzen Import abzulehnen.
 */
export const importBodySchema = strict({ dryRun: z.unknown().optional(), rows: z.unknown().optional() });

/** Was die Fachlogik für eine Nummer meldet, die es im Konto nicht gibt. */
export const NO_GAME = 'Dieses Spiel gibt es nicht.';
export const NO_PLAY = 'Diese Partie gibt es nicht.';

/** So viele Spiele liefern Listen, die es nicht anders begrenzen: Standard und Obergrenze. */
export const LIST_LIMIT = { default: 200, max: 500 } as const;

const LIMIT_MESSAGE = `Das Limit muss eine ganze Zahl von 1 bis ${LIST_LIMIT.max} sein.`;
export const limitSchema = z
	.number({ error: LIMIT_MESSAGE })
	.int(LIMIT_MESSAGE)
	.min(1, LIMIT_MESSAGE)
	.max(LIST_LIMIT.max, LIMIT_MESSAGE);

/** Ein Spiel in Listen: genug zum Auswählen, Filtern und Ergänzen von Kennungen, ohne Notiz, Farbe, Bild und Markierungen. */
export interface CompactGame {
	id: number;
	title: string;
	locationId: number | null;
	minPlayers: number | null;
	maxPlayers: number | null;
	bestPlayers: number[];
	poorPlayers: number[];
	minMinutes: number | null;
	maxMinutes: number | null;
	complexity: Game['complexity'];
	tags: string[];
	motif: Game['motif'];
	playedBefore: boolean | null;
}

export function compactGame(game: Game): CompactGame {
	return {
		id: game.id,
		title: game.title,
		locationId: game.locationId,
		minPlayers: game.minPlayers,
		maxPlayers: game.maxPlayers,
		bestPlayers: game.bestPlayers,
		poorPlayers: game.poorPlayers,
		minMinutes: game.minMinutes,
		maxMinutes: game.maxMinutes,
		complexity: game.complexity,
		tags: game.tags,
		motif: game.motif,
		playedBefore: game.playedBefore
	};
}

/** Ein Spiel in der Statistik: nur Nummer, Titel und Standort. */
export interface BriefGame {
	id: number;
	title: string;
	locationId: number | null;
}

export const briefGame = (game: Game): BriefGame => ({
	id: game.id,
	title: game.title,
	locationId: game.locationId
});

/** Der Standort, den `createLocation` angelegt hat, in der Form der Liste. */
export function addLocation(db: Database, accountId: number, name: string): LocationSummary {
	const id = createLocation(db, accountId, name);
	const created = listLocations(db, accountId).find((location) => location.id === id);
	if (!created) throw new DomainError('not_found', 'Diesen Standort gibt es nicht.');
	return created;
}

/** Der Mitspieler, den `createPlayer` angelegt hat, in der Form der Liste. */
export function addPlayer(db: Database, accountId: number, name: string): Player {
	const id = createPlayer(db, accountId, name);
	const created = listPlayers(db, accountId).find((player) => player.id === id);
	if (!created) throw new DomainError('not_found', 'Diesen Mitspieler gibt es nicht.');
	return created;
}

/**
 * Die Statistik, wie REST sie liefert: Jedes Spiel in der Form der Spielelisten (`publicGame`), also mit `hasImage`
 * statt der Kennung des Bildes. Die Kennung nützt nur mit der Sitzung der Oberfläche und gehört nicht in die Schnittstelle.
 */
export function publicStatistics({ mostPlayed, longestAgo, neverPlayed, noPlayYet }: Statistics) {
	return {
		mostPlayed: mostPlayed.map((entry) => ({ ...entry, game: publicGame(entry.game) })),
		longestAgo: longestAgo.map((entry) => ({ ...entry, game: publicGame(entry.game) })),
		neverPlayed: neverPlayed.map(publicGame),
		noPlayYet: noPlayYet.map(publicGame)
	};
}

/** Die Statistik für den heutigen Tag (Berlin), mit dem Tag. */
export function statisticsToday(
	db: Database,
	accountId: number,
	now: Date
): Statistics & { today: string } {
	const today = todayInBerlin(now);
	return { today, ...statistics(db, accountId, today) };
}

/** Die Partien zu den Filtern und in `total` die Zahl aller passenden, auch wenn `limit` die Liste kürzt. */
export function playsPage(
	db: Database,
	accountId: number,
	filters: PlayQuery
): { plays: Play[]; total: number } {
	// Eine Transaktion, damit Liste und Zahl denselben Stand sehen.
	return db.transaction(() => ({
		plays: listPlays(db, accountId, filters),
		total: countPlays(db, accountId, filters)
	}))();
}
