import { expect, it } from 'vitest';
import { loadBggValues } from '#lib/server/domain/bgg-data.js';
import { testDb } from '../support/db';

it('liefert die gespeicherten Werte zu bekannten Kennungen', () => {
	const { db } = testDb();
	db.prepare(
		`INSERT INTO bgg_data (bgg_id, name, min_players, max_players, min_minutes, max_minutes,
		   average_weight, votes, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(13, 'Catan', 3, 4, 60, 120, 2.3, '{"4":{"best":9,"recommended":1,"notRecommended":0}}', 'x');

	const values = loadBggValues(db, [13, 13, 99]);
	expect([...values]).toEqual([
		[
			13,
			{
				minPlayers: 3,
				maxPlayers: 4,
				minMinutes: 60,
				maxMinutes: 120,
				averageWeight: 2.3,
				votes: { '4': { best: 9, recommended: 1, notRecommended: 0 } }
			}
		]
	]);
	expect(loadBggValues(db, []).size).toBe(0);
});
