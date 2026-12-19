import type { Game, Play } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers, type Player } from '#lib/server/domain/players.js';
import { newestPlays } from '#lib/server/domain/plays.js';

/** Ein Spiel in der Datei: wie `Game`, aber ein eigenes Bild kommt nur als Ja oder Nein vor, ohne Kennung (die Bilder gehören zur Sicherung, nicht zum Export). */
export type ExportedGame = Omit<Game, 'imageId'> & { hasImage: boolean };

export interface AccountExport {
	/** Ändert sich, wenn sich die Form der Datei unverträglich ändert. */
	version: 1;
	exportedAt: string;
	locations: { id: number; name: string; isMain: boolean }[];
	players: Player[];
	/** Erst die im Regal, dann die archivierten. */
	games: ExportedGame[];
	plays: Play[];
}

/**
 * Alle eigenen Daten des Kontos zum Mitnehmen, auch die Listen der empfohlenen Spielerzahl. Nicht dabei
 * sind Schlüssel, Sitzungen und die Kennung beim Anmeldedienst, und von einem eigenen Bild nur, dass es
 * eines gibt.
 */
export function exportAccount(db: Database, accountId: number, now: Date = new Date()): AccountExport {
	return db.transaction(
		(): AccountExport => ({
			version: 1,
			exportedAt: now.toISOString(),
			locations: listLocations(db, accountId).map(({ id, name, isMain }) => ({ id, name, isMain })),
			players: listPlayers(db, accountId),
			games: [
				...searchGames(db, accountId, {}),
				...searchGames(db, accountId, { archived: true })
			].map(({ imageId, ...game }) => ({ ...game, hasImage: imageId !== null })),
			plays: newestPlays(db, accountId)
		})
	)();
}
