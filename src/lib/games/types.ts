import { z } from 'zod';

/** Vergleichsschlüssel für Namen und Titel: NFKC, Leerraum zusammenfassen und kürzen, kleingeschrieben. */
export function textKey(s: string): string {
	return s.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('de');
}

// Diese Datei läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.

export const COMPLEXITIES = ['leicht', 'mittel', 'schwer'] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** Angaben, die die KI schätzen darf. Die Reihenfolge ist die, in der `estimated` gespeichert wird. */
export const ESTIMABLE = [
	'minPlayers',
	'maxPlayers',
	'minMinutes',
	'maxMinutes',
	'complexity',
	'tags'
] as const;
export type Estimable = (typeof ESTIMABLE)[number];

export interface GameInput {
	title: string;
	locationId: number;
	minPlayers?: number | null;
	maxPlayers?: number | null;
	minMinutes?: number | null;
	maxMinutes?: number | null;
	complexity?: Complexity | null;
	tags?: string[];
	note?: string | null;
	color?: number | null;
	playedBefore?: boolean | null;
	bggId?: number | null;
	estimated?: Estimable[];
}

export interface Game extends Required<Omit<GameInput, 'locationId'>> {
	id: number;
	/** `null` bei archivierten Spielen. */
	locationId: number | null;
	imageId: string | null;
	archivedAt: string | null;
}

// Fehlt die Angabe oder hat sie die falsche Art, bekommt der Mensch jeweils eine passende Meldung.
const kind = (wrong: string, missing: string) => (issue: z.core.$ZodRawIssue) =>
	issue.input === undefined ? missing : wrong;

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
	.max(40, 'Ein Schlagwort darf höchstens 40 Zeichen haben.');

const ESTIMATED_MESSAGE =
	'Geschätzt sein können nur Spielerzahl, Dauer, Komplexität und Schlagwörter (minPlayers, maxPlayers, minMinutes, maxMinutes, complexity, tags).';

const gameObject = z.strictObject(
	{
		title: text('Titel', 'Der', 200, 'Gib einen Titel ein.'),
		locationId: z
			.number({ error: 'Wähle einen Standort.' })
			.int('Wähle einen Standort.')
			.positive('Wähle einen Standort.'),
		minPlayers: playerCountSchema.nullable().optional(),
		maxPlayers: playerCountSchema.nullable().optional(),
		minMinutes: minutesSchema.nullable().optional(),
		maxMinutes: minutesSchema.nullable().optional(),
		complexity: complexitySchema.nullable().optional(),
		tags: z
			.array(tagSchema, { error: 'Die Schlagwörter müssen eine Liste sein.' })
			.max(20, 'Es sind höchstens 20 Schlagwörter möglich.')
			.optional(),
		note: z
			.string({ error: 'Die Notiz muss Text sein.' })
			.max(2000, 'Die Notiz ist zu lang (höchstens 2000 Zeichen).')
			.nullable()
			.optional(),
		color: whole('Die Farbe muss eine Zahl von 1 bis 6 sein.', 1, 6).nullable().optional(),
		playedBefore: z
			.boolean({ error: '„Schon gespielt“ muss ja, nein oder unbekannt sein.' })
			.nullable()
			.optional(),
		bggId: z
			.number({ error: 'Die BGG-Kennung muss eine positive ganze Zahl sein.' })
			.int('Die BGG-Kennung muss eine positive ganze Zahl sein.')
			.positive('Die BGG-Kennung muss eine positive ganze Zahl sein.')
			.nullable()
			.optional(),
		// Doppelte Einträge entfallen; danach sind es höchstens so viele wie schätzbare Felder.
		estimated: z
			.array(z.enum(ESTIMABLE, { error: ESTIMATED_MESSAGE }), { error: ESTIMATED_MESSAGE })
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

/** Wie `gameInputSchema`, aber mit allen Feldern optional, für Änderungen. */
export const gameInputPatchSchema: z.ZodType<Partial<GameInput>> = gameObject.partial();
