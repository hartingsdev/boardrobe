// Übersetzt zwischen dem Formular für Spiele und `GameInput`. Läuft auch im Browser.
import type { PosterSource } from '#lib/games/poster.js';
import {
	ESTIMABLE,
	type Complexity,
	type Estimable,
	type Game,
	type GameInput,
	type MotifName
} from '#lib/games/types.js';

/**
 * Die Felder des Formulars so, wie sie im Browser stehen: Text, bei den Listen der empfohlenen
 * Spielerzahl die gewählten Personenzahlen.
 */
export interface GameFormValues {
	title: string;
	locationId: string;
	minPlayers: string;
	maxPlayers: string;
	bestPlayers: number[];
	poorPlayers: number[];
	minMinutes: string;
	maxMinutes: string;
	complexity: string;
	tags: string;
	note: string;
	color: string;
	motif: string;
	playedBefore: string;
}

const EMPTY: GameFormValues = {
	title: '',
	locationId: '',
	minPlayers: '',
	maxPlayers: '',
	bestPlayers: [],
	poorPlayers: [],
	minMinutes: '',
	maxMinutes: '',
	complexity: '',
	tags: '',
	note: '',
	color: '',
	motif: '',
	playedBefore: ''
};

const optional = (value: string | number | null): string => (value === null ? '' : String(value));

const MOTIF_LABELS: Record<MotifName, string> = {
	berge: 'Berge',
	vogel: 'Vogel',
	planet: 'Planet',
	mars: 'Mars',
	fliesen: 'Fliesen',
	fabrik: 'Fabrik',
	burg: 'Burg',
	insel: 'Insel',
	agenten: 'Agenten',
	pyramide: 'Pyramide',
	krone: 'Krone',
	baum: 'Baum',
	wuerfel: 'Würfel',
	stift: 'Stift',
	figuren: 'Spielfiguren',
	globus: 'Globus',
	kessel: 'Kessel',
	feld: 'Feld',
	mond: 'Mond',
	edelstein: 'Edelstein',
	zug: 'Zug'
};

/** Die Motive zur Auswahl, nach ihrem deutschen Namen geordnet. */
export const MOTIF_CHOICES = Object.entries(MOTIF_LABELS)
	.map(([value, label]) => ({ value, label }))
	.sort((a, b) => a.label.localeCompare(b.label, 'de'));

/** Die Namen der Plakatfarben 1 bis 8, in der Reihenfolge von `PALETTES`. */
export const COLOR_NAMES = ['Gelb', 'Hellblau', 'Orange', 'Nachtblau', 'Hellgrün', 'Rosa', 'Petrol', 'Flieder'];

/** Die beiden Listen der empfohlenen Spielerzahl. */
export type CountList = 'bestPlayers' | 'poorPlayers';
type Counts = Pick<GameFormValues, CountList>;

/** Diese Personenzahlen bietet das Formular an; gespeicherte Zahlen darüber bleiben sichtbar. */
export const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8];

/** Alle angebotenen Personenzahlen, aufsteigend: 1 bis 8 und, was darüber schon gewählt oder gespeichert ist. */
export function countChoices(...selections: number[][]): number[] {
	return [...new Set([...COUNTS, ...selections.flat()])].sort((a, b) => a - b);
}

/** Die Grenze aus einem Feld der Spielerzahl; ein leeres oder unlesbares Feld heißt: unbekannt. */
function bound(text: string): number | null {
	const value = number(text);
	return value === null || Number.isNaN(value) ? null : value;
}

/**
 * Darf diese Zahl gewählt werden? Ist die erlaubte Spielerzahl bekannt, nur innerhalb davon; eine
 * Zahl, die schon gewählt ist, bleibt wählbar, damit sie sich wieder abwählen lässt.
 */
export function countAvailable(
	values: Pick<GameFormValues, 'minPlayers' | 'maxPlayers'> & Counts,
	list: CountList,
	count: number
): boolean {
	const [min, max] = [bound(values.minPlayers), bound(values.maxPlayers)];
	const inside = (min === null || count >= min) && (max === null || count <= max);
	return inside || values[list].includes(count);
}

/** Wählt eine Zahl in einer Liste oder wählt sie ab; in der anderen Liste verschwindet sie dabei. */
export function chooseCount(values: Counts, list: CountList, count: number, on: boolean): Counts {
	const other = list === 'bestPlayers' ? 'poorPlayers' : 'bestPlayers';
	const chosen = on
		? [...new Set([...values[list], count])].sort((a, b) => a - b)
		: values[list].filter((entry) => entry !== count);
	return { [list]: chosen, [other]: on ? values[other].filter((entry) => entry !== count) : values[other] } as Counts;
}

/** Die Werte eines Spiels für das Formular. */
export function formValues(game: Game): GameFormValues {
	return {
		title: game.title,
		locationId: optional(game.locationId),
		minPlayers: optional(game.minPlayers),
		maxPlayers: optional(game.maxPlayers),
		bestPlayers: [...game.bestPlayers],
		poorPlayers: [...game.poorPlayers],
		minMinutes: optional(game.minMinutes),
		maxMinutes: optional(game.maxMinutes),
		complexity: optional(game.complexity),
		tags: game.tags.join(', '),
		note: optional(game.note),
		color: optional(game.color),
		motif: optional(game.motif),
		playedBefore: game.playedBefore === null ? '' : game.playedBefore ? 'ja' : 'nein'
	};
}

/** Wie `number`, aber für mehrere Werte unter einem Namen; was keine ganze Zahl ist, wird `NaN`. */
const counts = (data: FormData, name: string): number[] => data.getAll(name).map((value) => number(String(value)) ?? NaN);

/** Was abgeschickt wurde, um das Formular nach einem Fehler wieder zu füllen; ohne Angabe leer. */
export function submittedValues(data?: FormData): GameFormValues {
	const values = { ...EMPTY };
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
		if (name === 'bestPlayers' || name === 'poorPlayers') {
			// Was keine ganze Zahl ist, lässt sich nicht anzeigen; die Domäne hat es schon abgelehnt.
			values[name] = data ? counts(data, name).filter(Number.isFinite) : [];
			continue;
		}
		const value = data?.get(name);
		if (typeof value === 'string') values[name] = value;
	}
	return values;
}

/** Leer ist unbekannt; was keine ganze Zahl ist, wird `NaN`, und die Domäne lehnt es mit Meldung ab. */
function number(text: string): number | null {
	const value = text.trim();
	if (value === '') return null;
	return /^\d+$/.test(value) ? Number(value) : NaN;
}

/** Die Schlagwörter aus dem Feld „Art“, mit Komma getrennt. */
const tagList = (text: string): string[] =>
	text
		.split(',')
		.map((tag) => tag.trim())
		.filter(Boolean);

/** Was das Plakat eines Spiels bestimmt, so wie es gerade im Formular steht. */
export const posterPreview = (
	values: Pick<GameFormValues, 'title' | 'tags' | 'motif' | 'color'>,
	id: number
): PosterSource => ({
	id,
	title: values.title.trim(),
	tags: tagList(values.tags),
	// Ein abgelehntes Formular kann Werte enthalten, die es nicht zur Auswahl gibt.
	motif: Object.hasOwn(MOTIF_LABELS, values.motif) ? (values.motif as MotifName) : null,
	color: COLOR_NAMES[Number(values.color) - 1] ? Number(values.color) : null
});

/**
 * Die Eingaben als Angaben für die Domäne, die sie prüft. Alle Felder sind genannt, keines als
 * geschätzt (dafür gibt es `keptEstimates`). Ohne das Feld für den Standort (bei
 * archivierten Spielen) fehlt auch die Angabe.
 */
export function inputFromForm(data: FormData): GameInput {
	const values = submittedValues(data);
	const input = {
		title: values.title,
		minPlayers: number(values.minPlayers),
		maxPlayers: number(values.maxPlayers),
		bestPlayers: counts(data, 'bestPlayers'),
		poorPlayers: counts(data, 'poorPlayers'),
		minMinutes: number(values.minMinutes),
		maxMinutes: number(values.maxMinutes),
		complexity: (values.complexity || null) as Complexity | null,
		tags: tagList(values.tags),
		// Formulare senden Zeilenumbrüche als CRLF.
		note: values.note.replace(/\r\n/g, '\n').trim() || null,
		color: number(values.color),
		motif: (values.motif || null) as MotifName | null,
		playedBefore: values.playedBefore === '' ? null : values.playedBefore === 'ja'
	};
	return (data.has('locationId') ? { ...input, locationId: number(values.locationId) ?? NaN } : input) as GameInput;
}

/** Personenzahlen sind eine Menge: Reihenfolge und Doppelte ändern nichts. */
const canonical = (value: unknown): unknown =>
	Array.isArray(value) && value.every((entry) => typeof entry === 'number')
		? [...new Set(value)].sort((a, b) => a - b)
		: value;

/** Die geschätzten Felder, deren Wert das Formular nicht ändert; geänderte werden eigene Angaben. */
export function keptEstimates(game: Game, input: Partial<GameInput>): Estimable[] {
	// Vergleicht als JSON, weil Schlagwörter und Personenzahlen Listen sind.
	const same = (field: Estimable) =>
		JSON.stringify(canonical(game[field])) === JSON.stringify(canonical(input[field]));
	return ESTIMABLE.filter((field) => game.estimated.includes(field) && same(field));
}
