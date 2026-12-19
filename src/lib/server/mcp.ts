import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
	type CallToolResult,
	type Tool as ProtocolTool
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { COLOR_NAMES } from '#lib/games/form.js';
import { gameObjectSchema, importRowSchema, playObjectSchema } from '#lib/games/types.js';
import type { Caller } from '#lib/server/auth/bearer.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput, strict } from '#lib/server/domain/errors.js';
import {
	archiveGame,
	createGame,
	gameSearchSchema,
	getGame,
	publicGame,
	playedBeforeSchema,
	restoreGame,
	searchGames,
	setPlayedBefore,
	updateGame
} from '#lib/server/domain/games.js';
import { importGames } from '#lib/server/domain/import.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers } from '#lib/server/domain/players.js';
import { createPlay, deletePlay, playListSchema, updatePlay } from '#lib/server/domain/plays.js';
import {
	LIST_LIMIT,
	addLocation,
	addPlayer,
	briefGame,
	compactGame,
	gameIdSchema,
	limitSchema,
	nameBodySchema,
	playIdSchema,
	playsPage,
	restoreBodySchema,
	statisticsToday
} from '#lib/server/operations.js';

// Die Werkzeuge haben deutsche Namen und Beschreibungen, ihre Eingaben dieselben (englischen)
// Feldnamen wie der Body der REST-Schnittstelle und stammen aus denselben Schemas.

/**
 * Was `minPlayers`/`maxPlayers` und die beiden Listen der empfohlenen Spielerzahl bedeuten; steht in
 * der Beschreibung von `spiel_anlegen`, die anderen Werkzeuge verweisen darauf. Das Beispiel kommt
 * nur hier vor.
 */
const PLAYER_LISTS =
	'minPlayers und maxPlayers sind die Spielerzahl, die die Schachtel erlaubt. bestPlayers und poorPlayers sagen dagegen, wie gut das Spiel funktioniert: ' +
	'bestPlayers sind die Personenzahlen, mit denen es am besten funktioniert, poorPlayers die, mit denen es eher nicht gut funktioniert (jeweils Listen ganzer Zahlen). ' +
	'Beispiel: ein Spiel für 2 bis 5 Personen, das zu dritt und zu viert am besten ist und zu zweit nicht überzeugt, hat minPlayers 2, maxPlayers 5, bestPlayers [3, 4], poorPlayers [2]. ' +
	'Keine Zahl darf in beiden Listen stehen, und alle Zahlen müssen innerhalb von minPlayers bis maxPlayers liegen, soweit beide bekannt sind. ' +
	'Fülle beide Listen nur, soweit du das Spiel kennst, und nenne sie in estimated, wenn du sie geschätzt hast. ';

/** Bitte um das Motiv; gilt für alle Werkzeuge, die es setzen. */
const MOTIF =
	'motif bestimmt die Zeichnung auf dem Plakat des Spiels: Wähle das Motiv, das am besten zum Thema des Spiels passt, und lass es weg, wenn keines passt; in estimated gehört es nicht. ';

/** Was die Farbnummern bedeuten; gilt für dieselben Werkzeuge. */
const COLOR =
	`color ist der Farbsatz des Plakats: ${COLOR_NAMES.map((name, index) => `${index + 1} ${name}`).join(', ')}. Ohne color wählt die App einen, der zum Motiv passt. `;

interface ToolContext {
	db: Database;
	accountId: number;
	readOnly: boolean;
	now: Date;
}

interface ToolDefinition<Schema extends z.ZodType> {
	name: string;
	title: string;
	description: string;
	/** Prüft die Argumente und beschreibt sie im JSON-Schema. */
	input: Schema;
	/** Beschreibt die Argumente im JSON-Schema genauer, wo `input` bewusst lockerer prüft. */
	listing?: z.ZodType;
	/** Ändert Daten: Nur-lesen-Zugänge sehen und benutzen das Werkzeug nicht. */
	write: boolean;
	destructive?: boolean;
	idempotent?: boolean;
	run: (args: z.output<Schema>, context: ToolContext) => object;
}

type Tool = ToolDefinition<z.ZodType>;

const tool = <Schema extends z.ZodType>(definition: ToolDefinition<Schema>): Tool =>
	definition as unknown as Tool;

const probelaufMessage = 'Der Probelauf muss ja oder nein sein.';
const rowsMessage = 'Die Spiele müssen als Liste angegeben werden.';

const TOOLS: Tool[] = [
	tool({
		name: 'verbindung_pruefen',
		title: 'Verbindung prüfen',
		description:
			'Prüft, ob die Verbindung zur Brettspiel-App steht und ob dieser Zugang schreiben darf.',
		input: strict({}),
		write: false,
		run: (_args, { readOnly }) => ({ ok: true, schreiben: !readOnly })
	}),

	tool({
		name: 'spiele_suchen',
		title: 'Spiele suchen',
		description:
			'Sucht Spiele im Regal, mit archived: true die archivierten. Alle Filter sind optional und gelten zusammen: ' +
			'text (Teil des Titels), locationId, players (Spiele, die zu dieser Personenzahl passen), maxMinutes (höchstens so lange), ' +
			'complexity (leicht, mittel, schwer) und tag (ganzes Schlagwort). Wer nach players oder maxMinutes filtert, bekommt keine Spiele, ' +
			'bei denen diese Angabe fehlt; players richtet sich nach der erlaubten Spielerzahl (minPlayers, maxPlayers), nicht nach bestPlayers und poorPlayers. ' +
			'Die Antwort enthält kompakte Spiele (mit bestPlayers, poorPlayers und motif, ohne Notiz, Farbe und estimated) und in total die Zahl aller Treffer; ' +
			`limit begrenzt die Liste (Standard ${LIST_LIMIT.default}, höchstens ${LIST_LIMIT.max}). Alles zu einem Spiel liefert spiel_lesen.`,
		input: gameSearchSchema.extend({ limit: limitSchema.optional() }),
		write: false,
		run: ({ limit, ...filters }, { db, accountId }) => {
			const games = searchGames(db, accountId, filters);
			return {
				total: games.length,
				games: games.slice(0, limit ?? LIST_LIMIT.default).map(compactGame)
			};
		}
	}),

	tool({
		name: 'spiel_lesen',
		title: 'Spiel lesen',
		description:
			'Liefert alle Angaben zu einem Spiel: Standort, Spielerzahl (minPlayers, maxPlayers), die empfohlene Spielerzahl (bestPlayers, poorPlayers), Dauer, Komplexität, Schlagwörter, Notiz, Farbe, Motiv (motif), ' +
			'playedBefore und in estimated die Felder, die geschätzt sind und nicht von einem Menschen stammen.',
		input: strict({ id: gameIdSchema }),
		write: false,
		run: ({ id }, { db, accountId }) => publicGame(getGame(db, accountId, id))
	}),

	tool({
		name: 'spiel_anlegen',
		title: 'Spiel anlegen',
		description:
			'Legt ein Spiel an einem Standort an (locationId aus standorte_auflisten oder standort_anlegen). ' +
			'Nur title und locationId sind Pflicht. Trage nur ein, was du weißt. Hast du eine Angabe geschätzt, ' +
			'nenne ihr Feld in estimated (minPlayers, maxPlayers, bestPlayers, poorPlayers, minMinutes, maxMinutes, complexity, tags); ' +
			'so bleibt sichtbar, was nicht von der Schachtel oder vom Nutzer stammt. ' +
			PLAYER_LISTS +
			MOTIF +
			COLOR +
			'playedBefore sagt, ob das Spiel schon vor der App gespielt wurde. Mehrere Spiele auf einmal legt spiele_importieren an.',
		input: gameObjectSchema,
		write: true,
		destructive: false,
		run: (args, { db, accountId }) => publicGame(createGame(db, accountId, args))
	}),

	tool({
		name: 'spiel_aendern',
		title: 'Spiel ändern oder umziehen',
		description:
			'Ändert die genannten Angaben eines Spiels; alles andere bleibt. Mit locationId ziehst du das Spiel an einen anderen Standort um. ' +
			'Ein Feld auf null zu setzen leert es (minPlayers, maxPlayers, minMinutes, maxMinutes, complexity, note, color, motif, playedBefore). ' +
			'Ausnahmen: title und locationId lassen sich nicht leeren, tags, bestPlayers und poorPlayers leerst du mit [], und estimated ist eine Liste (siehe unten). ' +
			'Die Listen bestPlayers (am besten mit) und poorPlayers (eher nicht mit) nennen, wie gut das Spiel mit welcher Personenzahl funktioniert, minPlayers und maxPlayers dagegen, was die Schachtel erlaubt; das Beispiel steht bei spiel_anlegen. ' +
			'Trage sie nur ein, soweit du das Spiel kennst. Keine Zahl darf in beiden Listen stehen, alle müssen in der Spielerzahl liegen; ändere die Spielerzahl dann zusammen mit den Listen. ' +
			MOTIF +
			COLOR +
			'Zu estimated: Nenne dort die geänderten Felder, die du geschätzt hast, auch bestPlayers und poorPlayers. ' +
			'Ändert die Anfrage schätzbare Felder (minPlayers, maxPlayers, bestPlayers, poorPlayers, minMinutes, maxMinutes, complexity, tags), gilt estimated nur für diese; ' +
			'die Markierungen an den anderen Feldern bleiben. Ändert sie keines davon, ersetzt estimated die ganze Liste: ' +
			'Mit estimated: [] bestätigst du alle Schätzungen, zum Beispiel wenn der Nutzer sagt, dass sie stimmen. ' +
			'Archivierte Spiele lassen sich nicht umziehen; stelle sie mit spiel_wiederherstellen und einem Standort wieder her.',
		input: gameObjectSchema.partial().extend({ id: gameIdSchema }),
		write: true,
		destructive: true,
		run: ({ id, ...patch }, { db, accountId }) => publicGame(updateGame(db, accountId, id, patch))
	}),

	tool({
		name: 'spiel_archivieren',
		title: 'Spiel archivieren',
		description:
			'Legt ein Spiel ins Archiv. Es behält seinen Standort, steht dort aber nicht mehr im Regal und zählt nicht mehr in gameCount; seine Partien bleiben. ' +
			'Erst wenn der Standort in der App gelöscht wird, hat ein archiviertes Spiel keinen mehr. ' +
			'Mit spiel_wiederherstellen holst du es zurück. Endgültig löschen lässt sich ein Spiel nur in der App.',
		input: strict({ id: gameIdSchema }),
		write: true,
		destructive: true,
		idempotent: true,
		run: ({ id }, { db, accountId }) => publicGame(archiveGame(db, accountId, id))
	}),

	tool({
		name: 'spiel_wiederherstellen',
		title: 'Spiel wiederherstellen',
		description:
			'Holt ein archiviertes Spiel zurück ins Regal: ohne locationId an seinen alten Standort, mit locationId an diesen. ' +
			'Hat das Spiel keinen Standort mehr, weil er gelöscht wurde, ist locationId Pflicht. Ein Spiel im Regal bleibt, wo es ist.',
		input: restoreBodySchema.extend({ id: gameIdSchema }),
		write: true,
		destructive: false,
		idempotent: true,
		run: ({ id, locationId }, { db, accountId }) => publicGame(restoreGame(db, accountId, id, locationId))
	}),

	tool({
		name: 'vorher_gespielt_setzen',
		title: 'Schon gespielt setzen',
		description:
			'Setzt für bis zu 200 Spiele auf einmal, ob sie schon vor der App gespielt wurden: value true (ja), false (nein) oder null (unbekannt). ' +
			'Alles oder nichts: Gehört eines der Spiele nicht dazu, ändert sich keines. Antwort: updated, die Zahl der geänderten Spiele.',
		input: playedBeforeSchema,
		write: true,
		destructive: true,
		idempotent: true,
		run: ({ ids, value }, { db, accountId }) => ({
			updated: setPlayedBefore(db, accountId, ids, value)
		})
	}),

	tool({
		name: 'spiele_importieren',
		title: 'Spiele gesammelt importieren',
		description:
			'Legt bis zu 200 Spiele auf einmal an, zum Beispiel nach einem Foto vom Regal. Ablauf: ' +
			'1. Lies die Titel vom Foto und frage nach dem Standort, falls er nicht klar ist; der Standort muss schon existieren (standorte_auflisten, standort_anlegen). ' +
			'2. Ergänze Spielerzahl (minPlayers, maxPlayers), empfohlene Spielerzahl (bestPlayers: am besten mit, poorPlayers: eher nicht mit, jeweils eine Liste von Personenzahlen innerhalb der Spielerzahl; ein Beispiel steht bei spiel_anlegen), Dauer, Komplexität und Schlagwörter nur, soweit du sie kennst, ' +
			'und nenne jedes Feld, das du geschätzt hast, in estimated der Zeile. ' +
			MOTIF +
			COLOR +
			'3. Rufe das Werkzeug zuerst mit dem Probelauf auf (probelauf ist standardmäßig true, es wird nichts gespeichert) und zeige dem Nutzer die Liste. ' +
			'4. Importiere erst nach seiner Zustimmung mit probelauf: false. ' +
			'Jede Zeile trägt location, den Namen des Standorts (nicht die Nummer), sonst dieselben Angaben wie spiel_anlegen. ' +
			'Werte das Ergebnis Zeile für Zeile aus: Jede Zeile hat einen status. created heißt angelegt, ' +
			'created_elsewhere angelegt, obwohl es den Titel an einem anderen Standort schon gibt, duplicate übersprungen, weil es das Spiel schon gibt, ' +
			'error übersprungen, und message nennt den Grund. Gespeichert wird jede gültige Zeile, auch wenn andere Zeilen scheitern. ' +
			'index ist die Stelle der Zeile in deiner Liste (ab 0), gameId die Nummer des neuen Spiels, nur beim echten Lauf. ' +
			'Ein Aufruf darf höchstens etwa 500 KB groß sein: Halte Notizen kurz oder teile sehr große Listen auf.',
		input: strict({
			probelauf: z.boolean({ error: probelaufMessage }).default(true),
			rows: z.array(z.unknown(), { error: rowsMessage })
		}),
		listing: strict({
			probelauf: z.boolean({ error: probelaufMessage }).default(true),
			rows: z.array(importRowSchema, { error: rowsMessage }).max(200)
		}),
		write: true,
		destructive: false,
		run: ({ probelauf, rows }, { db, accountId }) => importGames(db, accountId, rows, probelauf)
	}),

	tool({
		name: 'standorte_auflisten',
		title: 'Standorte auflisten',
		description:
			'Listet die Standorte (Regale, Zimmer) mit id, name, isMain (Hauptstandort) und gameCount (Spiele im Regal, ohne archivierte).',
		input: strict({}),
		write: false,
		run: (_args, { db, accountId }) => ({ locations: listLocations(db, accountId) })
	}),

	tool({
		name: 'standort_anlegen',
		title: 'Standort anlegen',
		description:
			'Legt einen Standort an. Der erste Standort wird zum Hauptstandort. Gibt es den Namen schon (ohne Beachtung von Groß- und Kleinschreibung), ist das ein Fehler.',
		input: nameBodySchema,
		write: true,
		destructive: false,
		run: ({ name }, { db, accountId }) => addLocation(db, accountId, name)
	}),

	tool({
		name: 'mitspieler_auflisten',
		title: 'Mitspieler auflisten',
		description: 'Listet die Mitspieler mit id und name, nach Namen sortiert.',
		input: strict({}),
		write: false,
		run: (_args, { db, accountId }) => ({ players: listPlayers(db, accountId) })
	}),

	tool({
		name: 'mitspieler_anlegen',
		title: 'Mitspieler anlegen',
		description:
			'Legt einen Mitspieler an. Gibt es den Namen schon (ohne Beachtung von Groß- und Kleinschreibung), ist das ein Fehler. ' +
			'Neue Mitspieler lassen sich auch gleich beim Eintragen einer Partie mit newPlayers anlegen.',
		input: nameBodySchema,
		write: true,
		destructive: false,
		run: ({ name }, { db, accountId }) => addPlayer(db, accountId, name)
	}),

	tool({
		name: 'partien_auflisten',
		title: 'Partien auflisten',
		description:
			'Listet Partien, die neuesten zuerst. Filter (alle optional): gameId, from und to (Tage JJJJ-MM-TT, eingeschlossen) und limit ' +
			'(Standard 100, höchstens 500). Jede Partie nennt Spiel, Tag, Standort (locationId und der beim Eintragen festgehaltene locationName), Mitspieler und Notiz. ' +
			'In total steht die Zahl aller Partien, die zu den Filtern passen; ist sie größer als die Liste, hat limit sie gekürzt.',
		input: playListSchema,
		write: false,
		run: (filters, { db, accountId }) => playsPage(db, accountId, filters)
	}),

	tool({
		name: 'partie_eintragen',
		title: 'Partie eintragen',
		description:
			'Trägt eine Partie ein. Nur gameId ist Pflicht. playedOn (JJJJ-MM-TT, nicht in der Zukunft) ist ohne Angabe heute, ' +
			'locationId ohne Angabe der Standort des Spiels (null: keiner). Mitspieler nennst du mit playerIds (bekannte) und newPlayers (Namen; passende ' +
			'bekannte werden verwendet, unbekannte neu angelegt). Gib immer eine requestId mit (8 bis 100 Zeichen, zum Beispiel eine zufällige UUID): ' +
			'Wiederholst du den Aufruf mit derselben requestId, zum Beispiel nach einem Verbindungsabbruch, liefert er dieselbe Partie, ' +
			'statt eine zweite einzutragen.',
		input: playObjectSchema,
		write: true,
		destructive: false,
		run: (args, { db, accountId, now }) => createPlay(db, accountId, args, now)
	}),

	tool({
		name: 'partie_aendern',
		title: 'Partie ändern',
		description:
			'Ändert die genannten Angaben einer Partie (gameId, playedOn, locationId, playerIds, newPlayers, note); alles andere bleibt. ' +
			'Gib locationId nur an, wenn sich der Ort ändern soll, sonst lass es weg (weglassen); locationId: null leert den Ort samt dem festgehaltenen Namen. ' +
			'Nennst du playerIds oder newPlayers, ist beides zusammen die vollständige neue Liste der Mitspieler; playerIds: [] entfernt alle. ' +
			'note: null leert die Notiz.',
		input: playObjectSchema.omit({ requestId: true }).partial().extend({ id: playIdSchema }),
		write: true,
		destructive: true,
		run: ({ id, ...patch }, { db, accountId, now }) => updatePlay(db, accountId, id, patch, now)
	}),

	tool({
		name: 'partie_loeschen',
		title: 'Partie löschen',
		description:
			'Löscht eine Partie endgültig. Das lässt sich nicht rückgängig machen; frage den Nutzer vorher, wenn er es nicht ausdrücklich verlangt hat.',
		input: strict({ id: playIdSchema }),
		write: true,
		destructive: true,
		run: ({ id }, { db, accountId }) => {
			deletePlay(db, accountId, id);
			return { deleted: true, id };
		}
	}),

	tool({
		name: 'statistik',
		title: 'Statistik',
		description:
			'Liefert die Statistik mit allen vier Listen: mostPlayed (Spiele mit Partien nach Anzahl, mit rank und count, auch archivierte), ' +
			'longestAgo (Spiele im Regal, deren letzte Partie am längsten her ist, mit lastPlayed, days und rank), ' +
			'neverPlayed (Spiele im Regal ohne Partie, die auch vorher nicht gespielt wurden) und noPlayYet (Spiele im Regal ohne Partie, ' +
			'bei denen „vorher gespielt“ ja oder unbekannt ist). Die Spiele darin sind kurz (id, title, locationId). ' +
			`totals nennt, wie viele Einträge jede Liste ganz hat; limit kürzt jede Liste (Standard ${LIST_LIMIT.default}, höchstens ${LIST_LIMIT.max}).`,
		input: strict({ limit: limitSchema.optional() }),
		write: false,
		run: ({ limit }, { db, accountId, now }) => {
			const stats = statisticsToday(db, accountId, now);
			const size = limit ?? LIST_LIMIT.default;
			const withBrief = <T extends { game: Parameters<typeof briefGame>[0] }>(entries: T[]) =>
				entries.slice(0, size).map(({ game, ...rest }) => ({ game: briefGame(game), ...rest }));
			return {
				today: stats.today,
				totals: {
					mostPlayed: stats.mostPlayed.length,
					longestAgo: stats.longestAgo.length,
					neverPlayed: stats.neverPlayed.length,
					noPlayYet: stats.noPlayYet.length
				},
				mostPlayed: withBrief(stats.mostPlayed),
				longestAgo: withBrief(stats.longestAgo),
				neverPlayed: stats.neverPlayed.slice(0, size).map(briefGame),
				noPlayYet: stats.noPlayYet.slice(0, size).map(briefGame)
			};
		}
	})
];

const WRITE_TOOLS = new Set(TOOLS.filter((entry) => entry.write).map((entry) => entry.name));

let protocolTools: Map<string, ProtocolTool> | undefined;

/** Die Werkzeuge in der Form des Protokolls; das JSON-Schema entsteht einmal und gilt für alle. */
function describeTools(): Map<string, ProtocolTool> {
	protocolTools ??= new Map(
		TOOLS.map((entry): [string, ProtocolTool] => [
			entry.name,
			{
				name: entry.name,
				title: entry.title,
				description: entry.description,
				inputSchema: z.toJSONSchema(entry.listing ?? entry.input, {
					io: 'input',
					target: 'draft-7'
				}) as ProtocolTool['inputSchema'],
				annotations: {
					readOnlyHint: !entry.write,
					...(entry.write ? { destructiveHint: entry.destructive ?? false } : {}),
					...(entry.idempotent ? { idempotentHint: true } : {}),
					openWorldHint: false
				}
			}
		])
	);
	return protocolTools;
}

const answer = (value: object): CallToolResult => ({
	content: [{ type: 'text', text: JSON.stringify(value) }],
	structuredContent: value as Record<string, unknown>
});

const failed = (message: string): CallToolResult => ({
	content: [{ type: 'text', text: message }],
	isError: true
});

/** Ruft ein Werkzeug auf. Jeder Fehler wird zum Werkzeugergebnis mit `isError`, kein Protokollfehler. */
function callTool(name: string, args: unknown, context: ToolContext): CallToolResult {
	const entry = TOOLS.find((candidate) => candidate.name === name);
	if (!entry) return failed(`Dieses Werkzeug gibt es nicht: ${name}.`);
	if (entry.write && context.readOnly) {
		console.info(`mcp ${name} read_only`);
		return failed(
			`Dieser Zugang darf nur lesen. Das Werkzeug ${name} ändert Daten und steht darum nicht zur Verfügung.`
		);
	}
	try {
		const result = answer(entry.run(parseInput(entry.input, args ?? {}), context));
		console.info(`mcp ${name}`);
		return result;
	} catch (thrown) {
		if (thrown instanceof DomainError) {
			console.info(`mcp ${name} ${thrown.code}`);
			return failed(thrown.field ? `${thrown.message} (Angabe: ${thrown.field})` : thrown.message);
		}
		// Meldungen unerwarteter Fehler können Namen und Notizen enthalten: nur der Name wird protokolliert.
		console.error(`mcp ${name} internal ${thrown instanceof Error ? thrown.name : 'Unbekannt'}`);
		return failed('Etwas ist schiefgegangen. Bitte versuche es später noch einmal.');
	}
}

/**
 * Der MCP-Server für genau eine Anfrage von `caller`. Ein Nur-lesen-Zugang sieht nur die lesenden
 * Werkzeuge. Die Werkzeuge bedient der Server selbst statt über `registerTool` des SDK: So melden
 * auch ungültige Eingaben und ein verbotener Aufruf deutsch, und eine unerwartete Ausnahme verrät
 * keine Einzelheiten.
 */
export function buildMcpServer(db: Database, _config: Config, caller: Caller): McpServer {
	const server = new McpServer({ name: 'brettspiele', title: 'Brettspiele', version: '1.0.0' });
	server.server.registerCapabilities({ tools: {} });

	const visible = [...describeTools().values()].filter(
		(entry) => !caller.readOnly || !WRITE_TOOLS.has(entry.name)
	);
	server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: visible }));
	server.server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
		callTool(params.name, params.arguments, {
			db,
			accountId: caller.accountId,
			readOnly: caller.readOnly,
			now: new Date()
		})
	);
	return server;
}
