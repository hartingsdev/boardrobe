import { count } from './games.js';
import { formats } from './formats.js';
import type { Texts } from '../types.js';

const heading: Texts['shared']['heading'] = (name) => (name ? `Spiele von ${name}` : 'Ein Spieleregal');

const named = (action: string, { title, created }: Parameters<Texts['share']['deleteNamed']>[0]) =>
	`${action}: ${title}, erstellt am ${formats.day(created)}`;

export const share: Texts['share'] = {
	title: 'Regal teilen',
	entry: (links) =>
		links === 0 ? 'Per Link zeigen, was du hast' : links === 1 ? '1 Link gilt gerade' : `${links} Links gelten gerade`,
	intro:
		'Wer den Link hat, sieht ohne Konto deine Spiele mit Personenzahl und Spielzeit, immer auf dem aktuellen Stand. Orte, Archiv, Partien, Leute und Notizen bleiben privat. Ändern kann dort niemand etwas.',
	note: 'Für wen ist der Link?',
	noteHint: 'Siehst nur du, damit du ihn später wiedererkennst.',
	lifetime: 'Wie lange soll der Link gelten?',
	lifetimes: { '7': '7 Tage', '30': '30 Tage', none: 'Ohne Ende' },
	untilDay: (day) => `Bis zum ${formats.day(day)}. Du kannst ihn jederzeit vorher löschen.`,
	untilDeleted: 'Bis du ihn löschst.',
	name: 'Welcher Name soll oben stehen?',
	nameHint: `Oben steht dann „${heading('Kim')}“. Ohne Namen steht dort „${heading(null)}“.`,
	create: 'Link erstellen',

	created: 'Link erstellt. Du kannst ihn jetzt kopieren oder teilen.',
	send: 'Teilen',
	sendFailed: 'Das Teilen hat nicht geklappt. Kopiere den Link stattdessen.',
	sendNamed: (link) => named('Teilen', link),
	copy: 'Link kopieren',
	copyNamed: (link) => named('Link kopieren', link),
	preview: 'Vorschau',
	previewNamed: (link) => named('Vorschau', link),

	links: 'Deine Links',
	emptyTitle: 'Noch kein Link',
	emptyText: 'Sobald du einen erstellst, kannst du ihn hier jederzeit kopieren und teilen, sehen, wie lange er gilt, und ihn löschen.',
	withoutNote: 'Link ohne Notiz',
	titled: (title, time) => (time ? `${title}, ${time} Uhr` : title),
	createdOn: (day) => `Erstellt am ${formats.day(day)}`,
	worksUntil: (day) => `Gilt bis ${formats.day(day)}`,
	worksForever: 'Läuft nicht ab',
	expired: (day) => `Abgelaufen, galt bis ${formats.day(day)}`,
	says: (name) => `Oben steht „${heading(name)}“`,
	delete: 'Löschen',
	deleteNamed: (link) => named('Löschen', link),
	deleteQuestion: 'Diesen Link endgültig löschen? Wer ihn hat, sieht dein Regal dann sofort nicht mehr.',
	deleteExpiredQuestion: 'Diesen abgelaufenen Link aus der Liste löschen?',
	confirmDelete: 'Ja, löschen',
	deleted: 'Link gelöscht. Er funktioniert ab sofort nicht mehr.',
	deletedExpired: 'Link gelöscht.'
};

export const shared: Texts['shared'] = {
	heading,
	lead: (games) => `${count.games(games)}, nach Spielzeit sortiert`,
	emptyTitle: 'Noch nichts im Regal',
	emptyText: 'Schau später noch einmal vorbei. Neue Spiele erscheinen hier von selbst.',
	sharedWith: (app) => `Geteilt mit ${app}`,
	source: 'Quelltext',
	unavailable: 'Nicht mehr verfügbar'
};
