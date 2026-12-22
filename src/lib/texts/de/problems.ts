import type { Problems } from '../types.js';
import { common } from './common.js';
import { formats } from './formats.js';
import { gameForm, lists } from './game-form.js';
import { facts } from './games.js';
import { pictureProblems } from './pictures.js';

// First what is wrong, then what helps. Many of these only programs can cause, which get them in English; they are worded
// here all the same, because the interface may show any of them.

const and = formats.and;
const people = (count: number) => (count === 1 ? '1 Person' : `${count} Personen`);
const FROM = gameForm.minPlayers;
const TO = gameForm.maxPlayers;

/** `what` with its article: “Der Titel”. */
const tooLong = (what: string) => (max: number) => `${what} ist zu lang (höchstens ${max} Zeichen).`;
const badLink = (what: string) => `${what} muss eine ganze Adresse sein, die mit https:// oder http:// anfängt.`;
const amongThese = (what: string) => (choices: readonly string[]) => `${what} muss eins davon sein: ${choices.join(', ')}.`;
const listOfThese = (what: string) => (choices: readonly string[]) =>
	`${what} muss eine Liste aus diesen Werten sein: ${choices.join(', ')}.`;

export const problems: Problems = {
	// Whatever has a name
	nameMissing: 'Gib einen Namen ein.',
	nameNotText: 'Der Name muss ein Text sein.',
	nameTooLong: tooLong('Der Name'),

	// A game
	gameNotObject: 'Das Spiel muss als Objekt angegeben sein.',
	unknownField: (fields) => `${fields.length === 1 ? 'Dieses Feld' : 'Diese Felder'} gibt es nicht: ${fields.join(', ')}.`,
	titleMissing: 'Gib einen Titel ein.',
	titleNotText: 'Der Titel muss ein Text sein.',
	titleTooLong: tooLong('Der Titel'),
	chooseLocation: 'Wähle einen Ort.',
	locationsNotList: 'Die Orte müssen als Liste von IDs angegeben sein.',
	locationsEmpty: 'Ein Spiel braucht mindestens einen Ort.',
	locationsTooMany: (max) => `Ein Spiel kann höchstens ${max} Orte haben.`,
	locationNotInList: 'locationId muss einer der Orte aus locationIds sein.',
	playerCount: 'Die Personenzahl muss eine ganze Zahl von 1 bis 999 sein.',
	playerCountsNotList: 'Die Personenzahlen müssen eine Liste sein.',
	playerCountsTooMany: (max) => `Mehr als ${max} Personenzahlen gehen nicht.`,
	playersBelowMinimum: ({ min, max }) => `„${TO}“ (${max}) kann nicht kleiner sein als „${FROM}“ (${min}).`,
	countsAboveMaximum: ({ counts, list, limit }) =>
		`${and(counts)} ${counts.length === 1 ? 'passt' : 'passen'} nicht zu „${lists[list]}“: Das Spiel geht mit höchstens ${people(limit)}.`,
	maximumBelowCounts: ({ counts, list, limit }) =>
		counts.length === 1
			? `„${TO}“ (${limit}) passt nicht zu „${lists[list]}“, denn dort steht ${and(counts)}. Nimm die Zahl dort heraus oder erhöhe „${TO}“.`
			: `„${TO}“ (${limit}) passt nicht zu „${lists[list]}“, denn dort stehen ${and(counts)}. Nimm die Zahlen dort heraus oder erhöhe „${TO}“.`,
	countsBelowMinimum: ({ counts, list, limit }) =>
		`${and(counts)} ${counts.length === 1 ? 'passt' : 'passen'} nicht zu „${lists[list]}“: Das Spiel braucht mindestens ${people(limit)}.`,
	minimumAboveCounts: ({ counts, list, limit }) =>
		counts.length === 1
			? `„${FROM}“ (${limit}) passt nicht zu „${lists[list]}“, denn dort steht ${and(counts)}. Nimm die Zahl dort heraus oder verringere „${FROM}“.`
			: `„${FROM}“ (${limit}) passt nicht zu „${lists[list]}“, denn dort stehen ${and(counts)}. Nimm die Zahlen dort heraus oder verringere „${FROM}“.`,
	countsInBothLists: (counts) =>
		`${and(counts)} ${counts.length === 1 ? 'steht' : 'stehen'} unter „${lists.bestPlayers}“ und unter „${lists.poorPlayers}“. Jede Personenzahl gehört nur in eine der beiden Listen.`,
	minutes: 'Die Spielzeit muss eine ganze Zahl von 1 bis 6000 Minuten sein.',
	minutesBelowMinimum: ({ min, max }) =>
		`„${gameForm.maxMinutes}“ (${max}) kann nicht kleiner sein als „${gameForm.minMinutes}“ (${min}).`,
	complexity: 'Die Komplexität muss leicht, mittel oder schwer sein.',
	complexityFollows: ({ weight, complexity }) =>
		`Die Komplexität ergibt sich aus der Zahl: ${formats.number(weight)} ist ${facts.complexity[complexity].toLowerCase()}. Ändere oder entferne stattdessen die Zahl.`,
	weight: 'Die Zahl für die Komplexität muss zwischen 1 und 5 liegen.',
	categoriesNotList: 'Die Kategorien müssen eine Liste sein.',
	categoriesTooMany: (max) => `Ein Spiel kann höchstens ${max} Kategorien haben.`,
	tagsNotList: 'Die Stichwörter müssen eine Liste sein.',
	tagsTooMany: (max) => `Ein Spiel kann höchstens ${max} Stichwörter haben.`,
	mode: amongThese('Die Spielweise'),
	feel: listOfThese('Die Stimmung'),
	setupMinutes: 'Die Zeit für den Aufbau muss eine ganze Zahl von 0 bis 600 Minuten sein.',
	explainMinutes: 'Die Zeit zum Erklären muss eine ganze Zahl von 0 bis 600 Minuten sein.',
	explainersNotList: 'Wer die Regeln erklären kann, muss als Liste von IDs angegeben sein.',
	explainersTooMany: (max) => `Mehr als ${max} Leute, die die Regeln erklären können, gehen nicht.`,
	newPlayersNotList: 'Neue Leute müssen als Liste von Namen angegeben sein.',
	editionNotText: 'Die Ausgabe muss ein Text sein.',
	editionTooLong: tooLong('Die Ausgabe'),
	year: 'Das Jahr muss eine ganze Zahl von 1000 bis 2100 sein.',
	descriptionNotText: 'Die Beschreibung muss ein Text sein.',
	descriptionTooLong: tooLong('Die Beschreibung'),
	minAge: 'Das Mindestalter muss eine ganze Zahl von 1 bis 99 sein.',
	bggRating: 'Die Wertung bei BoardGameGeek muss eine Zahl von 1 bis 10 sein.',
	ratedOnWithoutRating:
		'Der Tag, an dem die Wertung nachgesehen wurde, geht nur zusammen mit einer Wertung. Gib die Wertung mit an oder lass den Tag weg.',
	ratedOnInFuture: 'Der Tag, an dem die Wertung nachgesehen wurde, kann nicht in der Zukunft liegen.',
	bggUrl: badLink('Der Link zu BoardGameGeek'),
	bggUrlTooLong: tooLong('Der Link zu BoardGameGeek'),
	rulesUrl: badLink('Der Link zu den Regeln'),
	rulesUrlTooLong: tooLong('Der Link zu den Regeln'),
	noteNotText: 'Die Notiz muss ein Text sein.',
	noteTooLong: tooLong('Die Notiz'),
	color: 'Die Farbe muss eine Zahl von 1 bis 8 sein.',
	motif: amongThese('Das Motiv'),
	playedBefore: 'Bei „Schon gespielt“ geht nur ja, nein oder unbekannt.',
	estimated: (fields) => `Nur diese Felder können geschätzt sein: ${fields.join(', ')}.`,
	estimatedTooMany: (max) => `Die Liste der geschätzten Felder ist zu lang (höchstens ${max} Einträge).`,
	date: 'Dieses Datum gibt es nicht, oder es ist nicht im Format JJJJ-MM-TT.',
	gameMissing: 'Dieses Spiel gibt es nicht.',
	someGameMissing: 'Mindestens eins der Spiele gibt es nicht.',
	archivedGameMoved: 'Ein archiviertes Spiel lässt sich nicht umstellen. Hol es zuerst zurück ins Regal.',
	restoreNeedsLocation: 'Wähle einen Ort, an den das Spiel zurückkommt.',
	gameHasPlays: 'Zu diesem Spiel gibt es Partien. Archiviere es stattdessen.',

	// An expansion
	expansionNotObject: 'Die Erweiterung muss als Objekt angegeben sein.',
	expansionsNotList: 'Die Erweiterungen müssen als Liste angegeben sein.',
	expansionsTooMany: (max) => `Mehr als ${max} Erweiterungen gehen nicht.`,
	expansionMissing: 'Diese Erweiterung gibt es nicht.',
	expansionNameTaken: (name) => `Eine Erweiterung namens „${name}“ gibt es bei diesem Spiel schon.`,
	inExpansion: ({ name, problem }) => `„${name}“: ${problem}`,

	// Categories and tags
	categoryNotText: 'Eine Kategorie muss ein Text sein.',
	categoryEmpty: 'Eine Kategorie kann nicht leer sein.',
	categoryTooLong: (max) => `Eine Kategorie kann höchstens ${max} Zeichen haben.`,
	categoryComma: 'In einer Kategorie geht kein Komma. Gib mehrere Kategorien einzeln ein.',
	categoryMissing: 'Diese Kategorie gibt es nicht.',
	categoryTaken: ({ name, mergeable }) =>
		mergeable
			? `Eine Kategorie namens „${name}“ gibt es schon. Du kannst die beiden zusammenlegen.`
			: `Eine Kategorie namens „${name}“ gibt es schon.`,
	categoryMergeItself: 'Wähle eine andere Kategorie zum Zusammenlegen.',
	tagNotText: 'Ein Stichwort muss ein Text sein.',
	tagEmpty: 'Ein Stichwort kann nicht leer sein.',
	tagTooLong: (max) => `Ein Stichwort kann höchstens ${max} Zeichen haben.`,
	tagComma: 'In einem Stichwort geht kein Komma. Gib mehrere Stichwörter einzeln ein.',
	tagMissing: 'Dieses Stichwort gibt es nicht.',
	tagTaken: ({ name, mergeable }) =>
		mergeable
			? `Das Stichwort „${name}“ gibt es schon. Du kannst die beiden zusammenlegen.`
			: `Das Stichwort „${name}“ gibt es schon.`,
	tagMergeItself: 'Wähle ein anderes Stichwort zum Zusammenlegen.',

	// Locations
	locationNotText: 'Der Ort muss ein Text sein.',
	locationNameMissing: 'Gib dem Ort einen Namen.',
	locationTooLong: tooLong('Der Ort'),
	locationMissing: 'Diesen Ort gibt es nicht.',
	locationNameTaken: (name) => `Einen Ort namens „${name}“ gibt es schon.`,
	locationInUse: 'Hier stehen noch Spiele. Stell sie zuerst woanders hin.',

	// Players
	playerMissing: 'Diese Person gibt es nicht.',
	playerNameTaken: ({ name, former }) =>
		former
			? `Eine Person namens „${name}“ gibt es schon. Sie steht nicht mehr auf der Liste, aber noch in alten Partien.`
			: `Eine Person namens „${name}“ gibt es schon.`,
	guestHasName: ({ name, title, playedOn }) =>
		`Am ${formats.day(playedOn)} war bei „${title}“ neben dieser Person auch ein Gast namens „${name}“ dabei. Ändere zuerst diese Partie oder nimm einen anderen Namen.`,
	playerInPlays:
		'Diese Person kommt in eingetragenen Partien vor. Nimm sie stattdessen von der Liste. Die Partien behalten den Namen.',

	// A play
	playNotObject: 'Die Partie muss als Objekt angegeben sein.',
	chooseGame: 'Wähle ein Spiel.',
	playLocation: 'Der Ort muss eine ID oder leer sein.',
	placeNotText: 'Der Ort muss ein Text sein.',
	placeMissing: 'Schreib, wo ihr gespielt habt, oder lass den Ort weg.',
	placeTooLong: tooLong('Der Ort'),
	locationAndPlace: 'Gib entweder einen Ort aus deiner Liste oder den Namen eines anderen an, nicht beides.',
	playerNotId: 'Eine Person muss als ID angegeben sein.',
	playersNotList: 'Die Leute müssen als Liste von IDs angegeben sein.',
	guestsNotList: 'Die Gäste müssen als Liste von Namen angegeben sein.',
	playersTooMany: (max) => `Mehr als ${max} Leute gehen bei einer Partie nicht.`,
	playExpansionsNotList: 'Die Erweiterungen müssen als Liste von IDs angegeben sein.',
	playExpansionsTooMany: (max) => `Mehr als ${max} Erweiterungen gehen bei einer Partie nicht.`,
	playExpansionMissing: 'Diese Erweiterung gibt es bei diesem Spiel nicht.',
	outcome: amongThese('Die Antwort'),
	outcomeReasons: (choices) => `Die Gründe müssen eine Liste aus diesen Werten sein: ${choices.join(', ')}.`,
	reasonsWithoutAnswer: 'Gründe gibt es nur zur Antwort „Passte nicht“.',
	winnersNotList: 'Wer gewonnen hat, muss als Liste von Namen angegeben sein.',
	won: 'Bei „Zusammen gewonnen“ geht nur ja, nein oder leer.',
	winnersOfCooperative:
		'In einem kooperativen Spiel gewinnen oder verlieren alle zusammen. Gib an, ob ihr gewonnen habt, statt einzelne Namen zu nennen.',
	wonNotCooperative:
		'Nur ein kooperatives Spiel gewinnt oder verliert man zusammen. Gib an, wer gewonnen hat, oder ändere die Spielweise.',
	winnerNotInPlay: (name) => `„${name}“ ist in dieser Partie nicht dabei. Gewinnen kann nur, wer mitgespielt hat.`,
	requestId: 'Die Kennung der Anfrage muss ein Text mit 8 bis 100 Zeichen sein.',
	playInFuture: 'Eine Partie kann nicht in der Zukunft liegen. Nimm heute oder einen früheren Tag.',
	playMissing: 'Diese Partie gibt es nicht.',

	// The account
	languageUnknown: 'Diese Sprache gibt es hier nicht. Wähle eine aus der Liste.',

	// Keys
	keyMissing: 'Diesen Schlüssel gibt es nicht.',
	keyDayOver: 'Dieser Tag ist vorbei. Nimm heute oder einen späteren.',
	keyLifetime: 'Wähle, wie lange der Schlüssel gelten soll.',
	keyLastDay: 'Wähle den letzten Tag, an dem der Schlüssel gelten soll.',

	// Links to the shelf
	linkMissing: 'Diesen Link gibt es nicht.',
	linkNoteTooLong: tooLong('Die Notiz'),
	linkNameTooLong: tooLong('Der Name'),
	linkLifetime: 'Wähle, wie lange der Link gelten soll.',
	linksTooMany: (max) => `Du hast schon ${max} Links. Lösche einen, bevor du einen neuen erstellst.`,
	linkUnavailable: 'Dieser Link ist abgelaufen, wurde gelöscht oder ist unvollständig. Frag dort nach, wo du ihn bekommen hast.',

	...pictureProblems,

	// Pages
	signInFirst: 'Melde dich zuerst an.',
	gone: 'Das gibt es nicht mehr.',
	reloadFirst: 'Lade die Seite neu und versuch es dann noch einmal.',
	requestTooLarge: 'Das ist zu viel auf einmal. Kürze deine Eingaben.',
	signInFailed: 'Die Anmeldung hat nicht geklappt oder ist abgelaufen. Melde dich noch einmal an.',
	signInUnavailable: 'Die Anmeldung ist gerade nicht erreichbar. Versuch es später noch einmal.',
	pageMissing: common.notFoundText,
	requestUnclear: 'Diese Anfrage versteht die App nicht.',
	unexpected: common.unexpectedText
};
