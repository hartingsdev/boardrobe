import { z } from 'zod';

/** Vergleichsschlüssel für Namen und Titel: NFKC, Leerraum zusammenfassen und kürzen, kleingeschrieben. */
export function textKey(s: string): string {
	return s.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('de');
}

// Diese Datei läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.

export const COMPLEXITIES = ['leicht', 'mittel', 'schwer'] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** Die Szenen, die das Plakat eines Spiels zeigen kann. Die Datenbank lässt genau diese zu (migrations/0003). */
export const MOTIFS = [
	'berge',
	'vogel',
	'planet',
	'mars',
	'fliesen',
	'fabrik',
	'burg',
	'insel',
	'agenten',
	'pyramide',
	'krone',
	'baum',
	'wuerfel',
	'stift',
	'figuren',
	'globus',
	'kessel',
	'feld',
	'mond',
	'edelstein',
	'zug'
] as const;
export type MotifName = (typeof MOTIFS)[number];

/** Angaben, die die KI schätzen darf. Die Reihenfolge ist die, in der `estimated` gespeichert wird. */
export const ESTIMABLE = [
	'minPlayers',
	'maxPlayers',
	'bestPlayers',
	'poorPlayers',
	'minMinutes',
	'maxMinutes',
	'complexity',
	'tags'
] as const;
export type Estimable = (typeof ESTIMABLE)[number];

export interface GameInput {
	title: string;
	locationId: number;
	/** Wie viele Personen die Schachtel erlaubt. */
	minPlayers?: number | null;
	maxPlayers?: number | null;
	/**
	 * Mit wie vielen Personen das Spiel am besten und mit wie vielen eher nicht gut funktioniert:
	 * aufsteigend, ohne Doppelte, keine Zahl in beiden Listen und, wo die erlaubte Spielerzahl bekannt
	 * ist, alle darin. Leer heißt: unbekannt.
	 */
	bestPlayers?: number[];
	poorPlayers?: number[];
	minMinutes?: number | null;
	maxMinutes?: number | null;
	complexity?: Complexity | null;
	tags?: string[];
	note?: string | null;
	/** Farbsatz des Plakats, 1 bis 8; leer: nach Motiv oder Nummer. */
	color?: number | null;
	/** Szene des Plakats; leer: nach der Art. Schmuck und keine Angabe, darum nicht schätzbar. */
	motif?: MotifName | null;
	playedBefore?: boolean | null;
	estimated?: Estimable[];
}

export interface Game extends Required<Omit<GameInput, 'locationId'>> {
	id: number;
	/** `null` nur bei archivierten Spielen, deren Standort gelöscht wurde. */
	locationId: number | null;
	imageId: string | null;
	archivedAt: string | null;
}

// Fehlt die Angabe oder hat sie die falsche Art, bekommt der Mensch jeweils eine passende Meldung.
const kind = (wrong: string, missing: string) => (issue: z.core.$ZodRawIssue) =>
	issue.input === undefined ? missing : wrong;

/** Ein Titel hat höchstens so viele Zeichen (UTF-16-Einheiten, wie `String.length` zählt). */
export const TITLE_MAX = 200;

/** Kürzt auf höchstens `max` UTF-16-Einheiten, ohne ein Zeichen aus zwei Einheiten (Emoji) zu zerreißen. */
export function cutText(value: string, max: number): string {
	if (value.length <= max) return value;
	const last = value.charCodeAt(max - 1);
	// Endet der Rest in der Mitte eines Paares (hohe Einheit vorn), fällt auch sie weg.
	return value.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

const text = (label: string, article: 'Der' | 'Die', max: number, missing: string) =>
	z
		.string({ error: kind(`${article} ${label} muss Text sein.`, missing) })
		.trim()
		.min(1, missing)
		.max(max, `${article} ${label} ist zu lang (höchstens ${max} Zeichen).`);

/** Name eines Standorts oder Mitspielers: gekürzt, 1 bis 200 Zeichen. */
export const nameSchema = text('Name', 'Der', 200, 'Gib einen Namen ein.');

const whole = (message: string, min: number, max: number) =>
	z
		.number({ error: message })
		.int(message)
		.min(min, message)
		.max(max, message);

/** Anzahl Personen: ganze Zahl von 1 bis 99. */
export const playerCountSchema = whole('Die Spielerzahl muss eine ganze Zahl von 1 bis 99 sein.', 1, 99);
/** Dauer: ganze Minuten von 1 bis 6000. */
export const minutesSchema = whole('Die Dauer muss eine ganze Zahl von 1 bis 6000 Minuten sein.', 1, 6000);
export const complexitySchema = z.enum(COMPLEXITIES, {
	error: 'Die Komplexität muss leicht, mittel oder schwer sein.'
});

const tagSchema = z
	.string({ error: 'Ein Schlagwort muss Text sein.' })
	.trim()
	.min(1, 'Ein Schlagwort darf nicht leer sein.')
	.max(40, 'Ein Schlagwort darf höchstens 40 Zeichen haben.')
	// Das Formular zeigt Schlagwörter durch Komma getrennt; mit einem Komma darin würde ein Schlagwort beim
	// nächsten Speichern im Formular stillschweigend zu zwei.
	.refine(
		(tag) => !tag.includes(','),
		'Ein Schlagwort darf kein Komma enthalten. Gib mehrere Schlagwörter als eigene Einträge der Liste an.'
	);

/** Notiz zu einem Spiel oder einer Partie: Text bis 2000 Zeichen, optional und leerbar. */
const noteSchema = z
	.string({ error: 'Die Notiz muss Text sein.' })
	.max(2000, 'Die Notiz ist zu lang (höchstens 2000 Zeichen).')
	.nullable()
	.optional();

/** Liste von Personenzahlen, aufsteigend und ohne Doppelte; höchstens 20 Einträge in der Eingabe. */
const playerListSchema = z
	.array(playerCountSchema, { error: 'Die Personenzahlen müssen eine Liste sein.' })
	.max(20, 'Es sind höchstens 20 Personenzahlen möglich.')
	.transform((counts) => [...new Set(counts)].sort((a, b) => a - b));

const ESTIMATED_MESSAGE =
	'Geschätzt sein können nur Spielerzahl, empfohlene Spielerzahl, Dauer, Komplexität und Schlagwörter (minPlayers, maxPlayers, bestPlayers, poorPlayers, minMinutes, maxMinutes, complexity, tags).';

const gameObject = z.strictObject(
	{
		title: text('Titel', 'Der', TITLE_MAX, 'Gib einen Titel ein.'),
		locationId: z
			.number({ error: 'Wähle einen Standort.' })
			.int('Wähle einen Standort.')
			.positive('Wähle einen Standort.'),
		minPlayers: playerCountSchema.nullable().optional(),
		maxPlayers: playerCountSchema.nullable().optional(),
		bestPlayers: playerListSchema.optional(),
		poorPlayers: playerListSchema.optional(),
		minMinutes: minutesSchema.nullable().optional(),
		maxMinutes: minutesSchema.nullable().optional(),
		complexity: complexitySchema.nullable().optional(),
		tags: z
			.array(tagSchema, { error: 'Die Schlagwörter müssen eine Liste sein.' })
			.max(20, 'Es sind höchstens 20 Schlagwörter möglich.')
			.optional(),
		note: noteSchema,
		color: whole('Die Farbe muss eine Zahl von 1 bis 8 sein.', 1, 8).nullable().optional(),
		motif: z
			.enum(MOTIFS, { error: `Das Motiv muss eines von diesen sein: ${MOTIFS.join(', ')}.` })
			.nullable()
			.optional(),
		playedBefore: z
			.boolean({ error: '„Schon gespielt“ muss ja, nein oder unbekannt sein.' })
			.nullable()
			.optional(),
		// Die rohe Liste ist begrenzt; doppelte Einträge entfallen, danach sind es höchstens so viele
		// wie schätzbare Felder.
		estimated: z
			.array(z.enum(ESTIMABLE, { error: ESTIMATED_MESSAGE }), { error: ESTIMATED_MESSAGE })
			.max(50, 'Die Liste der geschätzten Felder ist zu lang (höchstens 50 Einträge).')
			.transform((fields) => [...new Set(fields)])
			.optional()
	},
	{
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unbekannte Angabe: ${issue.keys.join(', ')}.`
				: 'Das Spiel muss als Objekt angegeben werden.'
	}
);

/**
 * Form und Grenzen eines Spiels, gemeinsam für Formular, REST, MCP und Import. Unbekannte Felder
 * werden abgelehnt, Titel und Schlagwörter gekürzt. Regeln, die gespeicherte Werte oder andere
 * Datensätze brauchen (Bereiche über Patches hinweg, Standort im Konto), prüft die Domäne.
 */
export const gameInputSchema: z.ZodType<GameInput> = gameObject;

/** Das Objektschema hinter `gameInputSchema`, damit andere Schemas es erweitern können (MCP-Werkzeuge). */
export const gameObjectSchema = gameObject;

/** Wie `gameInputSchema`, aber mit allen Feldern optional, für Änderungen. */
export const gameInputPatchSchema: z.ZodType<Partial<GameInput>> = gameObject.partial();

/** Eine Zeile des Sammelimports: wie ein Spiel, aber mit dem Namen des Standorts statt seiner Nummer. */
export type ImportRow = Omit<GameInput, 'locationId'> & { location: string };

/** Wie `gameInputSchema`, mit `location` (Name, über `textKey` zugeordnet) statt `locationId`. */
export const importRowSchema: z.ZodType<ImportRow> = gameObject
	.omit({ locationId: true })
	.extend({ location: text('Standort', 'Der', 200, 'Gib den Namen des Standorts an.') });

export interface PlayInput {
	gameId: number;
	/** Kalendertag `JJJJ-MM-TT` in Europe/Berlin; ohne Angabe heute. */
	playedOn?: string;
	/** Ohne Angabe der Standort des Spiels, `null` für keinen. */
	locationId?: number | null;
	playerIds?: number[];
	/** Namen, die zu bestehenden Mitspielern passen oder neu angelegt werden. */
	newPlayers?: string[];
	note?: string | null;
	/** Vom Client vergebene Kennung: dieselbe Kennung ergibt dieselbe Partie. */
	requestId?: string;
}

export interface Play {
	id: number;
	game: { id: number; title: string };
	playedOn: string;
	/** Der Standort der Partie; `null` ohne Standort oder nachdem er gelöscht wurde. */
	locationId: number | null;
	/** Name des Standorts beim Eintragen; bleibt, auch wenn der Standort umbenannt oder gelöscht wird. */
	locationName: string | null;
	players: { id: number; name: string }[];
	note: string | null;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Ist `value` ein Kalendertag der Form `JJJJ-MM-TT` (gregorianisch, mit Schaltjahren)? */
export function isCalendarDate(value: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
	if (!match) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	if (month < 1 || month > 12 || day < 1) return false;
	const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
	return day <= (month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1]);
}

const DATE_MESSAGE = 'Das Datum muss ein gültiger Tag im Format JJJJ-MM-TT sein.';

/** Kalendertag `JJJJ-MM-TT`; ob er in der Zukunft liegt, prüft die Domäne. */
export const dateSchema = z
	.string({ error: DATE_MESSAGE })
	.refine(isCalendarDate, { error: DATE_MESSAGE });

/** So viele Mitspieler hat eine Partie höchstens. */
export const MAX_PLAYERS_PER_PLAY = 50;
const PLAYERS_MESSAGE = `Eine Partie hat höchstens ${MAX_PLAYERS_PER_PLAY} Mitspieler.`;

const playObject = z.strictObject(
	{
		gameId: z
			.number({ error: 'Wähle ein Spiel.' })
			.int('Wähle ein Spiel.')
			.positive('Wähle ein Spiel.'),
		playedOn: dateSchema.optional(),
		locationId: z
			.number({ error: 'Der Standort muss eine Nummer oder leer sein.' })
			.int('Der Standort muss eine Nummer oder leer sein.')
			.positive('Der Standort muss eine Nummer oder leer sein.')
			.nullable()
			.optional(),
		playerIds: z
			.array(
				z
					.number({ error: 'Ein Mitspieler muss als Nummer angegeben werden.' })
					.int('Ein Mitspieler muss als Nummer angegeben werden.')
					.positive('Ein Mitspieler muss als Nummer angegeben werden.'),
				{ error: 'Die Mitspieler müssen als Liste von Nummern angegeben werden.' }
			)
			.max(MAX_PLAYERS_PER_PLAY, PLAYERS_MESSAGE)
			.optional(),
		newPlayers: z
			.array(nameSchema, { error: 'Die neuen Mitspieler müssen als Liste von Namen angegeben werden.' })
			.max(MAX_PLAYERS_PER_PLAY, PLAYERS_MESSAGE)
			.optional(),
		note: noteSchema,
		requestId: z
			.string({ error: 'Die Anfragekennung muss Text mit 8 bis 100 Zeichen sein.' })
			.min(8, 'Die Anfragekennung muss Text mit 8 bis 100 Zeichen sein.')
			.max(100, 'Die Anfragekennung muss Text mit 8 bis 100 Zeichen sein.')
			.optional()
	},
	{
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unbekannte Angabe: ${issue.keys.join(', ')}.`
				: 'Die Partie muss als Objekt angegeben werden.'
	}
);

/**
 * Form und Grenzen einer Partie, gemeinsam für Formular, REST und MCP, ebenso streng wie
 * `gameInputSchema`. Ob Spiel, Standort und Mitspieler zum Konto gehören und ob das Datum nicht
 * in der Zukunft liegt, prüft die Domäne.
 */
export const playInputSchema: z.ZodType<PlayInput> = playObject;

/** Das Objektschema hinter `playInputSchema`, damit andere Schemas es erweitern können (MCP-Werkzeuge). */
export const playObjectSchema = playObject;

/** Änderung einer Partie: alle Felder optional, ohne `requestId`, die nur zum Eintragen gehört. */
export type PlayPatch = Partial<Omit<PlayInput, 'requestId'>>;

/** Wie `playInputSchema`, aber mit allen Feldern optional und ohne `requestId`. */
export const playInputPatchSchema: z.ZodType<PlayPatch> = playObject
	.omit({ requestId: true })
	.partial();
