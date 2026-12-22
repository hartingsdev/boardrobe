import type { Texts } from '../types.js';

export const whatsNew: Texts['whatsNew'] = {
	title: 'Was ist neu',
	version: (version) => `Version ${version}`,
	unread: 'Neu',
	notes: {
		'1.2.1': ['Die Seite springt nicht mehr, wenn du die Sprache umstellst.'],
		'1.2.0': [
			'Boardrobe spricht jetzt Deutsch. Die Sprache stellst du unter „Meins“ um.',
			'Für richtig große Runden: Spiele und Partien gehen jetzt mit bis zu 999 Personen.',
			'Wird ein Gast zu einer Person in deiner Liste, zählen gemeinsame Partien nur noch einmal.',
			'Wird ein Spiel an zwei Stellen gleichzeitig geändert, bleiben beide Änderungen erhalten.'
		]
	}
};
