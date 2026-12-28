import type { Texts } from '../types.js';

export const ui: Texts['ui'] = {
	skipToContent: 'Zum Inhalt springen',
	sections: 'Bereiche',
	back: 'Zurück',
	backTo: (page) => `Zurück: ${page}`,
	cancel: 'Abbrechen',
	close: 'Schließen',
	dismissMessage: 'Meldung schließen',
	copied: 'Kopiert.',
	copyFailed: 'Das Kopieren hat nicht geklappt. Markiere den Text und kopiere ihn selbst.',
	create: (entry) => `„${entry}“ anlegen`,
	added: (entries) => `${entries.join(', ')} hinzugefügt.`,
	alreadyChosen: 'Schon ausgewählt.',
	removed: (entry) => `${entry} entfernt.`,
	remove: ({ entry, note }) => `${entry}${note ? `, ${note},` : ''} entfernen`,
	suggestions: (field) => `Vorschläge: ${field}`
};

export const common: Texts['common'] = {
	pageTitle: ({ page, app }) => `${page} – ${app}`,
	area: 'Meins',
	nav: { games: 'Spiele', diary: 'Tagebuch', stats: 'Statistik' },

	optional: '(optional)',
	yes: 'Ja',
	no: 'Nein',
	notSure: 'Unklar',
	save: 'Speichern',
	saved: 'Gespeichert.',
	edit: 'Ändern',
	cancel: 'Abbrechen',
	delete: 'Löschen',
	confirmDelete: 'Ja, löschen',
	deleteNamed: (name) => `Löschen: ${name}`,
	deleteForGood: (name) => `„${name}“ endgültig löschen?`,
	deleted: (name) => `„${name}“ ist gelöscht.`,
	name: 'Name',
	location: 'Ort',
	chooseLocation: 'Ort wählen',

	discardTitle: 'Eingaben verwerfen?',
	keepEditing: 'Behalten',
	discard: 'Verwerfen',

	entriesKept: 'Deine Eingaben sind noch da. Speichere sie noch einmal.',
	failed: 'Das hat nicht geklappt.',
	failedTryAgain: 'Das hat nicht geklappt. Versuch es noch einmal.',
	failedLater: 'Das hat nicht geklappt. Versuch es gleich noch einmal.',
	offline: 'Keine Verbindung. Versuch es später noch einmal.',
	failedKept: 'Das hat nicht geklappt. Deine Eingaben sind noch da. Versuch es gleich noch einmal.',
	unsavedAfterLeaving: (reason) => `Deine Eingaben sind nicht gespeichert.${reason && ` ${reason}`}`,
	openFormAgain: 'Formular wieder öffnen',
	signedOutElsewhere:
		'Du bist nicht mehr angemeldet. Melde dich in einem neuen Tab an und speichere dann hier noch einmal.',

	notFoundTitle: 'Diese Seite gibt es nicht',
	errorTitle: 'Das hat nicht geklappt',
	errorNumber: (status) => `Fehler ${status}`,
	tryAgain: 'Noch einmal versuchen',
	notFoundText: 'Vielleicht wurde sie gelöscht, oder in der Adresse ist ein Tippfehler.',
	unexpectedText: 'Versuch es in ein paar Minuten noch einmal.',
	toGames: 'Zu deinen Spielen'
};
