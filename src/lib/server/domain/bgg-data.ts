import type { BggValues } from '#lib/games/effective.js';
import type { Votes } from '#lib/games/rating.js';
import type { Database } from '#lib/server/db.js';

type BggRow = Omit<BggValues, 'votes'> & { bggId: number; votes: string };

/** Die gespeicherten BGG-Werte zu diesen Kennungen; unbekannte fehlen. Gehören keinem Konto. */
export function loadBggValues(db: Database, bggIds: number[]): Map<number, BggValues> {
	const rows = db
		.prepare(
			`SELECT bgg_id AS bggId, min_players AS minPlayers, max_players AS maxPlayers,
			        min_minutes AS minMinutes, max_minutes AS maxMinutes,
			        average_weight AS averageWeight, votes
			 FROM bgg_data WHERE bgg_id IN (SELECT value FROM json_each(?))`
		)
		.all(JSON.stringify(bggIds)) as BggRow[];
	return new Map(
		rows.map(({ bggId, votes, ...values }) => [bggId, { ...values, votes: JSON.parse(votes) as Votes }])
	);
}
