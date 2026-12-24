import { count } from './games.js';
import type { Texts } from '../types.js';

/** The names of a list, cut after three of more than four. */
const some = (names: string[]) =>
	names.length <= 4 ? names.join(', ') : `${names.slice(0, 3).join(', ')} und noch ${names.length - 3}`;

export const more: Texts['more'] = {
	shelf: 'Dein Regal',
	locations: 'Wo deine Spiele stehen',
	locationsText: ({ names, games }) => (names.length ? `${some(names)}: ${count.games(games)}` : 'Noch kein Ort'),
	categories: 'Kategorien',
	tags: 'Stichwörter',
	labelsText: (names) => some(names) || 'Noch keine',
	archive: 'Archiv',
	archiveText: (games) => (games ? `${count.games(games)} nicht mehr im Regal` : 'Spiele, die nicht mehr im Regal stehen'),
	company: 'Mit wem du spielst',
	players: 'Leute',
	playersText: (names) => some(names) || 'Noch niemand dabei',
	account: 'Dein Konto',
	access: 'KI verbinden',
	accessText: 'Spiele per Foto oder im Chat hinzufügen',
	export: 'Kopie sichern',
	exportText: 'Alles herunterladen, was du eingetragen hast',
	whatsNewText: 'Was das letzte Update gebracht hat',
	about: 'Über die App',
	aboutText: 'Quelltext und verwendete Software',
	language: { label: 'Sprache', browser: 'Wie im Browser', save: 'Sprache speichern' },
	signOut: 'Abmelden',
	version: ({ app, version }) => `${app} ${version}`
};

const added = (name: string) => `„${name}“ wurde hinzugefügt.`;
const deleteQuestion = (name: string) => `„${name}“ löschen?`;
export const named: Texts['named'] = { added };

export const locations: Texts['locations'] = {
	new: 'Neuer Ort',
	add: 'Ort hinzufügen',
	intro: 'Hier stehen deine Spiele. Ist ein Spiel nicht am Stammplatz, zeigt die App seinen Ort unter dem Poster.',
	emptyTitle: 'Noch kein Ort',
	emptyText: 'Fang mit dem Ort an, an dem die meisten deiner Spiele stehen, zum Beispiel „Zuhause“.',
	deleteQuestion: ({ name }) => deleteQuestion(name),
	facts: ({ isMain, games }) => (isMain ? `Stammplatz, ${count.games(games)}` : count.games(games)),
	makeMain: 'Zum Stammplatz machen',
	nowMain: (name) => `„${name}“ ist jetzt der Stammplatz.`
};

export const players: Texts['players'] = {
	new: 'Neue Person',
	add: 'Person hinzufügen',
	intro:
		'Wer regelmäßig mitspielt. Diese Leute schlägt die App vor, wenn du eine Partie einträgst. Gäste, die nur einmal dabei sind, trägst du direkt bei der Partie ein. Hier stehen sie nicht.',
	emptyTitle: 'Noch niemand dabei',
	emptyText: 'Wer hier steht, wird vorgeschlagen, wenn du eine Partie einträgst.',
	deleteQuestion: ({ name }) => deleteQuestion(name),
	retireText:
		'Nicht mehr regelmäßig dabei? Alte Partien behalten den Namen, und du kannst es jederzeit rückgängig machen.',
	retire: 'Von der Liste nehmen',
	retired: (name) => `„${name}“ steht nicht mehr auf der Liste.`,
	former: 'Nicht mehr auf der Liste',
	restore: 'Zurück auf die Liste',
	restoreNamed: (name) => `Zurück auf die Liste: ${name}`,
	restored: (name) => `„${name}“ steht wieder auf der Liste.`
};

const merge = {
	into: 'Zusammenlegen mit',
	merge: 'Zusammenlegen',
	mergeQuestion: ({ name, into }: { name: string; into: string }) =>
		`„${name}“ mit „${into}“ zusammenlegen? Das lässt sich nicht rückgängig machen.`,
	confirmMerge: 'Ja, zusammenlegen',
	merged: ({ name, into }: { name: string; into: string }) => `„${name}“ wurde mit „${into}“ zusammengelegt.`
};
/** The start of the sentence for one game and for several. */
const lose = (games: number) => (games === 1 ? '1 Spiel verliert' : `${games} Spiele verlieren`);

export const labels: Texts['labels'] = {
	category: {
		...merge,
		title: 'Kategorien',
		new: 'Neue Kategorie',
		add: 'Kategorie hinzufügen',
		intro:
			'Was für Spiele du hast, ganz grob. Neue Kategorien kannst du auch direkt anlegen, während du ein Spiel einträgst.',
		emptyTitle: 'Noch keine Kategorie',
		emptyText: 'Fang mit einer Art von Spielen an, nach der du oft suchst, zum Beispiel „Familie“.',
		deleteQuestion: ({ name, games }) =>
			games === 0
				? deleteQuestion(name)
				: `${deleteQuestion(name)} ${lose(games)} diese Kategorie. Kein Spiel wird gelöscht.`,
		mergeHint: (name) =>
			`Die Spiele darin bekommen die andere Kategorie, und „${name}“ verschwindet. Das lässt sich nicht rückgängig machen.`,
		choose: 'Kategorie wählen'
	},
	tag: {
		...merge,
		title: 'Stichwörter',
		new: 'Neues Stichwort',
		add: 'Stichwort hinzufügen',
		intro:
			'Was du sonst noch wiederfinden willst, zum Beispiel wie ein Spiel funktioniert oder wovon es handelt. Neue Stichwörter kannst du auch direkt anlegen, während du ein Spiel einträgst.',
		emptyTitle: 'Noch kein Stichwort',
		emptyText: 'Fang mit etwas an, das mehrere deiner Spiele gemeinsam haben, zum Beispiel „Drafting“.',
		deleteQuestion: ({ name, games }) =>
			games === 0
				? deleteQuestion(name)
				: `${deleteQuestion(name)} ${lose(games)} dieses Stichwort. Kein Spiel wird gelöscht.`,
		mergeHint: (name) =>
			`Die Spiele damit bekommen das andere Stichwort, und „${name}“ verschwindet. Das lässt sich nicht rückgängig machen.`,
		choose: 'Stichwort wählen'
	}
};

export const archive: Texts['archive'] = {
	title: 'Archiv',
	intro: 'Diese Spiele stehen nicht mehr im Regal. Ihre Partien bleiben im Tagebuch.',
	emptyTitle: 'Das Archiv ist leer',
	emptyText:
		'Wenn du ein Spiel weggibst, das du schon gespielt hast, kannst du es auf seiner Seite unter „Ändern“ archivieren.',
	noPlay: 'Keine Partie eingetragen',
	lastLocation: (location) => `Zuletzt hier: ${location}`,
	restore: 'Zurück ins Regal',
	restoreNamed: (title) => `Zurück ins Regal: ${title}`,
	restored: ({ title, location }) => `„${title}“ steht wieder im Regal: ${location}`,
	needsLocation: { before: 'Damit es zurück ins Regal kann, brauchst du erst einen ', link: 'Ort', after: '.' }
};

export const exporting: Texts['exporting'] = {
	title: 'Kopie sichern',
	text: 'Eine Datei mit allem, was du eingetragen hast: Orte, Leute, Spiele samt Archiv und alle Partien. Sie ist im Format JSON, damit auch andere Programme sie lesen können. Deine Schlüssel und die Links zum Teilen sind nicht dabei, und bei eigenen Bildern steht nur, welche Spiele eins haben.',
	download: 'Datei herunterladen'
};

export const about: Texts['about'] = {
	title: 'Über die App',
	licence: ({ app, licence }) =>
		`${app} ist freie Software unter der ${licence}. Alle dürfen sie nutzen und verändern. Wer sie weitergibt oder andere sie über ein Netzwerk nutzen lässt, muss den Quelltext der eigenen Fassung unter derselben Lizenz anbieten.`,
	source: 'Quelltext und Lizenztext',
	packages: 'Verwendete Software',
	packagesText: (app) =>
		`${app} baut auf den folgenden Open-Source-Paketen auf. Jedes behält seine eigene Lizenz und seinen Urheberrechtshinweis. Die Schriften stehen unter der SIL Open Font License.`,
	packageCount: (count) => (count === 1 ? '1 Paket' : `${count} Pakete`)
};
