import { facts } from './games.js';
import { formats } from './formats.js';
import type { Texts } from '../types.js';

/** The errors about these two lists name them as well (problems.ts). */
export const lists = { bestPlayers: 'Am besten mit', poorPlayers: 'Eher nicht mit' };
const ESTIMATED = 'Geschätzt. Wenn du etwas änderst, zählt dein Wert.';

export const gameForm: Texts['gameForm'] = {
	addTitle: 'Spiel hinzufügen',
	added: (title) => `„${title}“ steht jetzt im Regal.`,
	editTitle: 'Spiel ändern',
	editTitleOf: (title) => `${title} ändern`,
	archive: 'Archivieren',
	archiveText:
		'Ein archiviertes Spiel steht nicht mehr im Regal. Seine Partien bleiben, und unter „Meins“ kannst du es zurückholen.',
	archived: (title) => `„${title}“ ist jetzt im Archiv.`,

	estimated: (hint) => (hint ? `${hint} ${ESTIMATED}` : ESTIMATED),
	unseen: 'nichts zu sehen',
	unseenError: 'Einen der Namen kann niemand sehen. Entferne den Eintrag „nichts zu sehen“.',

	title: 'Titel',
	locations: (offered) => (offered > 1 ? 'Orte' : 'Ort'),
	minPlayers: 'Personen ab',
	maxPlayers: 'Personen bis',
	minMinutes: 'Minuten ab',
	maxMinutes: 'Minuten bis',
	recommended: 'Empfohlene Personenzahl',
	recommendedHint: (limited) =>
		`Mit wie vielen Leuten ist das Spiel am besten, und mit wie vielen eher nicht so gut? Das ist etwas anderes als die Personenzahl auf der Schachtel.${limited ? ' Zahlen außerhalb der Personenzahl sind gesperrt.' : ''}`,
	lists,
	moved: ({ players, to, from }) =>
		`${players} steht jetzt unter „${lists[to]}“ und nicht mehr unter „${lists[from]}“.`,
	complexity: 'Komplexität',
	complexityFollows: (complexity) => `Komplexität: ${facts.complexity[complexity]}, ergibt sich aus der Zahl`,
	weight: 'Zahl von 1 bis 5 (optional)',
	weightHint: 'Wie bei BoardGameGeek, zum Beispiel 2,27. Leicht, mittel oder schwer ergibt sich dann daraus.',
	categories: 'Kategorien',
	categoriesHint: 'Was für ein Spiel ist es? Tippe, um eine Kategorie zu finden oder neu anzulegen.',
	tags: 'Stichwörter',
	tagsHint: 'Was du sonst noch wiederfinden willst, zum Beispiel Drafting, Kartenspiel oder Zu zweit.',
	filledIn: (count) => `${count} ausgefüllt`,

	styleGroup: 'Spielgefühl',
	mode: 'Spielweise',
	feel: 'Stimmung',
	startGroup: 'Einstieg',
	setupMinutes: 'Minuten Aufbau',
	explainMinutes: 'Minuten Erklären',
	explainers: 'Wer kann die Regeln erklären?',
	explainersHint: 'Tippe, um jemanden zu finden oder neu hinzuzufügen.',
	aboutGroup: 'Beschreibung, Ausgabe und Links',
	description: 'Beschreibung',
	descriptionHint: 'Ein Satz: Worum geht es in dem Spiel?',
	edition: 'Ausgabe',
	editionHint: 'Zum Beispiel Zweite Auflage.',
	year: 'Jahr',
	minAge: 'Mindestalter',
	bggRating: 'Wertung bei BoardGameGeek',
	bggRatingHint: 'Von 1 bis 10. Die App merkt sich, dass du heute nachgesehen hast.',
	bggRatingHintSaved: (day) => `Von 1 bis 10, nachgesehen am ${formats.day(day)}.`,
	bggUrl: 'Link zu BoardGameGeek',
	rulesUrl: 'Link zu den Regeln',
	pictureGroup: 'Bild und Poster',
	motif: 'Motiv',
	motifHint: 'Ohne eigenes Bild zeichnet die App ein Poster.',
	motifAutomatic: 'Automatisch',
	motifs: {
		mountains: 'Berge',
		bird: 'Vogel',
		planet: 'Planet',
		mars: 'Mars',
		tiles: 'Plättchen',
		factory: 'Fabrik',
		castle: 'Burg',
		island: 'Insel',
		agents: 'Agenten',
		pyramid: 'Pyramide',
		crown: 'Krone',
		tree: 'Baum',
		dice: 'Würfel',
		pencil: 'Bleistift',
		meeples: 'Meeples',
		globe: 'Globus',
		cauldron: 'Kessel',
		field: 'Feld',
		moon: 'Mond',
		gem: 'Edelstein',
		train: 'Zug'
	},
	colour: 'Farbe',
	colourAutomatic: 'Automatisch',
	colours: ['Gelb', 'Hellblau', 'Orange', 'Nachtblau', 'Hellgrün', 'Rosa', 'Petrol', 'Flieder'],
	note: 'Notiz',
	playedBefore: 'Schon vor der App gespielt?'
};

export const expansionForm: Texts['expansionForm'] = {
	addTitle: 'Erweiterung hinzufügen',
	added: (name) => `„${name}“ hinzugefügt.`,
	editTitle: 'Erweiterung ändern',
	editTitleOf: (name) => `${name} ändern`,
	forGame: (title) => `Für ${title}`,
	deleteQuestion: 'Diese Erweiterung löschen? Ihr Name bleibt in den Partien stehen, in denen sie dabei war.',
	nameHint: 'Ohne den Titel des Spiels.',
	changes: 'Was ändert sich damit? Lass leer, was gleich bleibt.'
};
