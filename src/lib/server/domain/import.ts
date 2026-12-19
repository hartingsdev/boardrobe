import { cutText, importRowSchema, textKey, TITLE_MAX, type ImportRow } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { createGame } from '#lib/server/domain/games.js';

export type { ImportRow };

export interface ImportRowResult {
	/** Stelle der Zeile in der Eingabe, ab 0. */
	index: number;
	/** Der gekürzte Titel; bei Zeilen, die kein Spiel mit Titel sind, leer. */
	title: string;
	/**
	 * `created`: angelegt. `created_elsewhere`: angelegt, den Titel gibt es aber an einem anderen
	 * Standort. `duplicate`: übersprungen, den Titel gibt es schon am selben Standort oder im Archiv.
	 * `error`: übersprungen, `message` sagt, warum.
	 */
	status: 'created' | 'created_elsewhere' | 'duplicate' | 'error';
	message?: string;
	/** Nummer des neuen Spiels; nur bei einem echten Lauf. */
	gameId?: number;
}

export interface ImportResult {
	dryRun: boolean;
	rows: ImportRowResult[];
}

const MAX_ROWS = 200;

/** Bricht die Transaktion eines Probelaufs ab und trägt das Ergebnis hinaus. */
class DryRunRollback extends Error {
	constructor(readonly rows: ImportRowResult[]) {
		super('Probelauf');
	}
}

interface Known {
	locationId: number | null;
	archived: boolean;
}

const quoted = (name: string) => `„${name}“`;

/**
 * Importiert bis zu 200 Spiele in einer Transaktion. Jede Zeile gilt für sich: Fehler in einer Zeile
 * (falsche Angaben, unbekannter Standort, Dublette) werden gemeldet, die übrigen Zeilen laufen
 * weiter. Ein unerwarteter Fehler, etwa der Datenbank, nimmt alles zurück und wird weitergegeben.
 * Der Probelauf geht denselben Weg und nimmt am Ende alles zurück; er liefert dieselben Status,
 * aber keine `gameId`. Als Dublette gilt derselbe Titel (über `textKey`) am selben Standort oder
 * im Archiv; an einem anderen Standort wird das Spiel angelegt und der Fund gemeldet.
 */
export function importGames(
	db: Database,
	accountId: number,
	rows: unknown[],
	dryRun: boolean
): ImportResult {
	if (!Array.isArray(rows)) {
		throw new DomainError('invalid', 'Die Spiele müssen als Liste angegeben werden.', 'rows');
	}
	if (rows.length > MAX_ROWS) {
		throw new DomainError(
			'invalid',
			`Du kannst höchstens ${MAX_ROWS} Spiele auf einmal importieren.`,
			'rows'
		);
	}
	if (typeof dryRun !== 'boolean') {
		throw new DomainError('invalid', 'Der Probelauf muss ja oder nein sein.', 'dryRun');
	}
	try {
		return db
			.transaction((): ImportResult => {
				const results = importAll(db, accountId, rows, dryRun);
				if (dryRun) throw new DryRunRollback(results);
				return { dryRun, rows: results };
			})
			.immediate();
	} catch (error) {
		if (error instanceof DryRunRollback) return { dryRun: true, rows: error.rows };
		throw error;
	}
}

function importAll(
	db: Database,
	accountId: number,
	rows: unknown[],
	dryRun: boolean
): ImportRowResult[] {
	// Standorte und Titel des Kontos werden einmal geladen und mit jeder angelegten Zeile ergänzt.
	const byName = new Map<string, number>();
	const nameOf = new Map<number, string>();
	for (const location of db
		.prepare('SELECT id, name, name_key AS nameKey FROM locations WHERE account_id = ?')
		.all(accountId) as { id: number; name: string; nameKey: string }[]) {
		byName.set(location.nameKey, location.id);
		nameOf.set(location.id, location.name);
	}
	const known = new Map<string, Known[]>();
	const remember = (key: string, entry: Known) => known.set(key, [...(known.get(key) ?? []), entry]);
	for (const game of db
		.prepare(
			`SELECT title_key AS titleKey, location_id AS locationId, archived_at IS NOT NULL AS archived
			 FROM games WHERE account_id = ?`
		)
		.all(accountId) as { titleKey: string; locationId: number | null; archived: number }[]) {
		remember(game.titleKey, { locationId: game.locationId, archived: game.archived === 1 });
	}
	const collator = new Intl.Collator('de');

	return Array.from({ length: rows.length }, (_, index): ImportRowResult => {
		const raw = rows[index];
		const failed = (title: string, message: string): ImportRowResult => ({
			index,
			title,
			status: 'error',
			message
		});
		if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
			return failed('', 'Diese Zeile muss ein Spiel als Objekt sein.');
		}

		let row: ImportRow;
		try {
			row = parseInput(importRowSchema, raw);
		} catch (error) {
			if (!(error instanceof DomainError)) throw error;
			const title = (raw as { title?: unknown }).title;
			return failed(typeof title === 'string' ? cutText(title.trim(), TITLE_MAX) : '', error.message);
		}
		const { location, ...game } = row;
		const locationId = byName.get(textKey(location));
		if (locationId === undefined) {
			return failed(game.title, `Standort ‚${location}‘ gibt es nicht. Lege ihn zuerst an.`);
		}

		const key = textKey(game.title);
		const same = known.get(key) ?? [];
		if (same.some((entry) => entry.locationId === locationId && !entry.archived)) {
			return {
				index,
				title: game.title,
				status: 'duplicate',
				message: `Gibt es schon am Standort ${quoted(nameOf.get(locationId) as string)}.`
			};
		}
		if (same.some((entry) => entry.archived)) {
			return { index, title: game.title, status: 'duplicate', message: 'Gibt es schon im Archiv.' };
		}
		const elsewhere = [
			...new Set(same.flatMap((entry) => (entry.locationId === null ? [] : [entry.locationId])))
		]
			.map((id) => nameOf.get(id) as string)
			.sort(collator.compare);

		try {
			const created = createGame(db, accountId, { ...game, locationId });
			remember(key, { locationId, archived: false });
			const result: ImportRowResult = {
				index,
				title: created.title,
				status: elsewhere.length > 0 ? 'created_elsewhere' : 'created'
			};
			if (elsewhere.length > 0) {
				const places = elsewhere.map(quoted).join(', ');
				result.message = `Angelegt, obwohl es das Spiel schon ${
					elsewhere.length === 1 ? 'am Standort' : 'an den Standorten'
				} ${places} gibt.`;
			}
			if (!dryRun) result.gameId = created.id;
			return result;
		} catch (error) {
			if (!(error instanceof DomainError)) throw error;
			return failed(game.title, error.message);
		}
	});
}
