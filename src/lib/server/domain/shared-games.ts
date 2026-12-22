import { colorOf, sceneOf } from '#lib/shared/poster-source.js';
import type { SharedGame } from '#lib/shared/share-link.js';
import type { MotifName } from '#lib/shared/types.js';
import type { Database } from '#lib/server/db.js';
import { CATEGORIES, TAGS, namesJson } from '#lib/server/domain/labels.js';
import { sharedAccountOf, type GrantedReader } from '#lib/server/scope.js';
import { compareNames } from '#lib/texts/formats.js';

interface Row {
	id: number;
	title: string;
	minPlayers: number | null;
	maxPlayers: number | null;
	minMinutes: number | null;
	maxMinutes: number | null;
	bestPlayers: string;
	poorPlayers: string;
	motif: MotifName | null;
	color: number | null;
	imageId: string | null;
	categories: string;
	tags: string;
}

/**
 * The games on the shelf for somebody who was let in by a link, sorted by title: the order in which they were
 * added is nobody’s business.
 *
 * The columns are listed here on purpose instead of leaving things out of a whole `Game`: everything a page loads
 * reaches the browser, and a new column of `games` must not get there by itself. Categories and tags are only read to
 * choose the poster and go no further, nor do the ids of the account. One trace of them is left on purpose: a game with
 * neither a colour nor a motif has the colour that follows from its id (`colorOf`), so that its poster looks as it does
 * for the owner. That tells the remainder of the id when divided by the number of colours.
 */
export function sharedGames(db: Database, viewer: GrantedReader): SharedGame[] {
	const rows = db
		.prepare(
			`SELECT id, title, min_players AS minPlayers, max_players AS maxPlayers, min_minutes AS minMinutes,
			 max_minutes AS maxMinutes, best_players AS bestPlayers, poor_players AS poorPlayers, motif, color,
			 image_id AS imageId, ${namesJson(CATEGORIES)} AS categories, ${namesJson(TAGS)} AS tags
			 FROM games WHERE account_id = ? AND archived_at IS NULL`
		)
		.all(sharedAccountOf(viewer)) as Row[];
	rows.sort((a, b) => compareNames(a.title, b.title) || a.id - b.id);
	return rows.map((row, index) => {
		const drawn = { ...row, categories: JSON.parse(row.categories) as string[], tags: JSON.parse(row.tags) as string[] };
		return {
			id: index + 1,
			title: row.title,
			minPlayers: row.minPlayers,
			maxPlayers: row.maxPlayers,
			minMinutes: row.minMinutes,
			maxMinutes: row.maxMinutes,
			bestPlayers: JSON.parse(row.bestPlayers) as number[],
			poorPlayers: JSON.parse(row.poorPlayers) as number[],
			motif: sceneOf(drawn),
			color: colorOf(drawn),
			imageId: row.imageId
		};
	});
}
