// Übersetzt zwischen dem Formular für Spiele und `GameInput`. Läuft auch im Browser.
import { ESTIMABLE, type Complexity, type Estimable, type Game, type GameInput } from '#lib/games/types.js';

/** Die Felder des Formulars als Text, so wie sie im Browser stehen. */
export interface GameFormValues {
	title: string;
	locationId: string;
	minPlayers: string;
	maxPlayers: string;
	minMinutes: string;
	maxMinutes: string;
	complexity: string;
	tags: string;
	note: string;
	color: string;
	playedBefore: string;
}

const EMPTY: GameFormValues = {
	title: '',
	locationId: '',
	minPlayers: '',
	maxPlayers: '',
	minMinutes: '',
	maxMinutes: '',
	complexity: '',
	tags: '',
	note: '',
	color: '',
	playedBefore: ''
};

const optional = (value: string | number | null): string => (value === null ? '' : String(value));

/** Die Werte eines Spiels für das Formular. */
export function formValues(game: Game): Record<keyof GameFormValues, string> {
	return {
		title: game.title,
		locationId: optional(game.locationId),
		minPlayers: optional(game.minPlayers),
		maxPlayers: optional(game.maxPlayers),
		minMinutes: optional(game.minMinutes),
		maxMinutes: optional(game.maxMinutes),
		complexity: optional(game.complexity),
		tags: game.tags.join(', '),
		note: optional(game.note),
		color: optional(game.color),
		playedBefore: game.playedBefore === null ? '' : game.playedBefore ? 'ja' : 'nein'
	};
}

/** Was abgeschickt wurde, um das Formular nach einem Fehler wieder zu füllen; ohne Angabe leer. */
export function submittedValues(data?: FormData): GameFormValues {
	const values = { ...EMPTY };
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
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
		minMinutes: number(values.minMinutes),
		maxMinutes: number(values.maxMinutes),
		complexity: (values.complexity || null) as Complexity | null,
		tags: values.tags
			.split(',')
			.map((tag) => tag.trim())
			.filter(Boolean),
		// Formulare senden Zeilenumbrüche als CRLF.
		note: values.note.replace(/\r\n/g, '\n').trim() || null,
		color: number(values.color),
		playedBefore: values.playedBefore === '' ? null : values.playedBefore === 'ja'
	};
	return (data.has('locationId') ? { ...input, locationId: number(values.locationId) ?? NaN } : input) as GameInput;
}

/** Die geschätzten Felder, deren Wert das Formular nicht ändert; geänderte werden eigene Angaben. */
export function keptEstimates(game: Game, input: Partial<GameInput>): Estimable[] {
	// Vergleicht als JSON, weil Schlagwörter eine Liste sind.
	const same = (field: Estimable) => JSON.stringify(game[field]) === JSON.stringify(input[field]);
	return ESTIMABLE.filter((field) => game.estimated.includes(field) && same(field));
}
