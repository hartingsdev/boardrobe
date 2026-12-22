import { count } from './games.js';
import type { Texts } from '../types.js';

export const stats: Texts['stats'] = {
	title: 'Statistik',
	lists: {
		most: 'Am meisten gespielt',
		longest: 'Lange nicht gespielt',
		never: 'Nie gespielt',
		open: 'Noch keine Partie eingetragen'
	},
	rank: (rank) => `Platz ${rank}`,
	place: (rank) => `${rank}.`,
	daysAgo: (days) => (days === 0 ? 'heute' : days === 1 ? 'gestern' : `vor ${days} Tagen`),
	winsOf: ({ won, plays }) => `${won} von ${plays}`,
	openText: 'Wähle Spiele aus und sag, ob du sie schon gespielt hattest, bevor du die App benutzt hast.',
	allPlayed: 'Jedes Spiel war schon auf dem Tisch.',
	showAll: (total) => `Alle ${total} Spiele zeigen`,
	wins: 'Wer gewonnen hat',
	winsText: 
		'Wie oft jede Person gewonnen hat. Es zählen nur Partien, bei denen sie dabei war und das Ergebnis eingetragen ist.',
	selectFirst: 'Wähle zuerst ein paar Spiele aus.',
	markedPlayed: (games) => `${count.games(games)} als schon gespielt markiert.`,
	markedNever: (games) => `${count.games(games)} als nie gespielt markiert.`,
	selectAll: 'Alle auswählen',
	selectNone: 'Keins auswählen',
	selected: (games) => `${count.games(games)} ausgewählt`,
	clearSelection: 'Auswahl aufheben',
	allSorted: 'Alles zugeordnet.',
	playedBefore: 'Schon gespielt',
	neverPlayed: 'Nie gespielt',
	emptyTitle: 'Noch nichts zu zählen',
	emptyText: 'Füge erst ein Spiel hinzu und trag dann deine erste Partie ein.',
	firstPlayTitle: 'Trag deine erste Partie ein',
	firstPlayText: 'Dann siehst du hier, was du am meisten spielst und was schon lange im Regal wartet.'
};
