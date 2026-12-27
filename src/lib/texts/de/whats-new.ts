import type { Texts } from '../types.js';

export const whatsNew: Texts['whatsNew'] = {
	title: 'Was ist neu',
	version: (version) => `Version ${version}`,
	unread: 'Neu',
	notes: {
		'1.3.0': [
			'Zeig anderen deine Spiele: Unter „Meins“ kannst du einen Link zu deinem Regal erstellen. Zum Öffnen braucht niemand ein Konto.',
			'Die Suche findet Spiele auch mit Tippfehlern und ohne Akzente.',
			'Boardrobe fragt nach, bevor du ein Formular mit ungespeicherten Änderungen verlässt.',
			'Wenn etwas nicht klappt, steht die Meldung direkt dort, wo du gerade bist, und verschwindet nicht nach ein paar Sekunden.',
			'Leichter zu bedienen mit Tastatur oder Vorlese-Programm.',
			'Nach diesem Update meldest du dich einmal neu an. Wird ein Konto gesperrt, endet jetzt auch sein Zugriff.'
		],
		'1.2.1': ['Die Seite springt nicht mehr, wenn du die Sprache umstellst.'],
		'1.2.0': [
			'Boardrobe spricht jetzt Deutsch. Die Sprache stellst du unter „Meins“ um.',
			'Für richtig große Runden: Spiele und Partien gehen jetzt mit bis zu 999 Personen.',
			'Wird ein Gast zu einer Person in deiner Liste, zählen gemeinsame Partien nur noch einmal.',
			'Wird ein Spiel an zwei Stellen gleichzeitig geändert, bleiben beide Änderungen erhalten.'
		]
	}
};
