import { formats } from './formats.js';
import type { Texts } from '../types.js';

type Facts = Texts['facts'];
type Range = Parameters<Facts['players']>[0];

/** “2–4”, “ab 2” or “bis 4”; `null` if nothing is known. */
function range({ min, max }: Range): string | null {
	if (min === null && max === null) return null;
	if (max === null) return `ab ${min}`;
	if (min === null) return `bis ${max}`;
	return min === max ? String(min) : `${min}–${max}`;
}
/** “2–4 Personen”; `null` if nothing is known. */
export function playersRange(players: Range): string | null {
	const text = range(players);
	return text && `${text} ${players.max === 1 || (players.min === 1 && players.max === null) ? 'Person' : 'Personen'}`;
}
const minutesRange = (minutes: Range): string | null => {
	const text = range(minutes);
	return text && `${text} min`;
};
const listed = (parts: (string | number | null | false | undefined)[]) => parts.filter(Boolean).join(', ');
const whole = (part: string) => part.replaceAll(' ', '\u00a0');

export const count: Texts['count'] = {
	games: (count) => (count === 1 ? '1 Spiel' : `${count} Spiele`),
	plays: (count) => (count === 1 ? '1 Partie' : `${count} Partien`)
};

const TOGETHER = ['', 'allein', 'zu zweit', 'zu dritt', 'zu viert', 'zu fünft', 'zu sechst', 'zu siebt'];
/** “zu viert”: how many are at the table, inside a sentence. Beyond seven nobody says it like that. */
export const together = (players: number) => TOGETHER[players] || `mit ${players} Personen`;

const advice: Facts['advice'] = ({ rating, players }) =>
	TOGETHER[players] ? `${rating === 'best' ? 'Am besten' : 'Eher nicht'} ${TOGETHER[players]}` : '';

const mode: Facts['mode'] = { competitive: 'Gegeneinander', cooperative: 'Kooperativ', teams: 'In Teams' };
const feel: Facts['feel'] = { sociable: 'Gesellig', thinky: 'Knifflig', relaxed: 'Entspannt', tense: 'Spannend' };
/** All of them are adjectives, so inside a line they are in lower case. */
const feelInLine = (entry: keyof typeof feel) => feel[entry].toLowerCase();

export const facts: Facts = {
	unknown: 'unbekannt',
	complexity: { light: 'Leicht', medium: 'Mittel', heavy: 'Schwer' },
	mode,
	feel,
	players: (players) => range(players) ?? 'unbekannt',
	minutes: (minutes) => minutesRange(minutes) ?? 'unbekannt',
	short: ({ minPlayers, maxPlayers, minMinutes, maxMinutes }) => {
		const players = playersRange({ min: minPlayers, max: maxPlayers });
		const minutes = minutesRange({ min: minMinutes, max: maxMinutes });
		if (players === null && minutes === null) return 'Personen und Zeit unbekannt';
		return `${players === null ? 'Personen unbekannt' : whole(players)}, ${whole(minutes ?? 'Zeit unbekannt')}`;
	},
	advice,
	recommendation: ({ bestPlayers, poorPlayers }) => {
		const poor = poorPlayers.length > 0 && `mit ${formats.or(poorPlayers)}`;
		if (bestPlayers.length === 0) return poor ? `Eher nicht ${poor}` : '';
		return `Am besten mit ${formats.or(bestPlayers)}${poor ? `, eher nicht ${poor}` : ''}`;
	},
	style: (game) => {
		const [first, ...others] = game.feel;
		if (game.mode) return listed([mode[game.mode], ...game.feel.map(feelInLine)]);
		return first ? listed([feel[first], ...others.map(feelInLine)]) : '';
	},
	start: ({ setupMinutes, explainMinutes }) =>
		listed([
			setupMinutes !== null && `${setupMinutes} min Aufbau`,
			explainMinutes !== null && `${explainMinutes} min Erklären`
		]),
	edition: ({ edition, year }) => listed([edition, year]),
	weight: (weight) => `${formats.number(weight)} von 5`,
	age: (years) => `Ab ${years}`,
	bggRating: ({ rating, on }) => listed([formats.rating(rating), on && formats.month(on)]),
	expansion: ({ year, minPlayers, maxPlayers, minMinutes, maxMinutes }) =>
		listed([
			year,
			playersRange({ min: minPlayers, max: maxPlayers }),
			minutesRange({ min: minMinutes, max: maxMinutes })
		])
};

export const minuteChoice = (minutes: number) =>
	({ 0: 'Egal', 60: '1 h', 120: '2 h' })[minutes] ?? `${minutes} min`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const games: Texts['games'] = {
	title: 'Spiele',
	add: 'Spiel hinzufügen',
	search: 'Spiele suchen',
	searchPlaceholder: 'Suchen',
	askPlayers: 'Wie viele seid ihr?',
	askMinutes: 'Wie viel Zeit habt ihr?',
	playerChoice: (players) => (players === 0 ? 'Egal' : String(players)),
	minuteChoice,
	// “Egal wie viele” is too wide for the narrow row. So the empty choice names what is chosen there.
	playerChoiceAlone: (players) => (players === 0 ? 'Personen' : capital(together(players))),
	minuteChoiceAlone: (minutes) => (minutes === 0 ? 'Zeit' : minuteChoice(minutes)),
	onlyAt: (location) => `Nur ${location}`,
	matches: (count) => `${count} Treffer`,
	similarMatches: (count) => `Kein genauer Treffer, ${count === 1 ? '1 ähnlicher Titel' : `${count} ähnliche Titel`}`,
	shelves: {
		short: 'Bis 30 min',
		medium: '30 bis 60 min',
		long: 'Über 1 Stunde',
		unknown: 'Angaben fehlen',
		similar: 'Ähnliche Titel'
	},
	onlySimilar: (text) => `Kein genauer Treffer für „${text}“.`,
	elsewhere: (locations) => `${locations.length > 1 ? 'Orte' : 'Ort'}: ${locations.join(', ')}`,
	noMatchTitle: 'Kein Spiel passt',
	noMatchText: 'Ändere Personen, Zeit oder Suche.',
	hiddenTitle: 'Von den Filtern ausgeblendet',
	hiddenText: (text, count) =>
		count === 1
			? `1 Titel enthält „${text}“, passt aber nicht zu den anderen Filtern.`
			: `${count} Titel enthalten „${text}“, passen aber nicht zu den anderen Filtern.`,
	hiddenSimilarText: (text, count) =>
		`Kein genauer Treffer für „${text}“. ` +
		(count === 1
			? '1 ähnlicher Titel passt nicht zu den anderen Filtern.'
			: `${count} ähnliche Titel passen nicht zu den anderen Filtern.`),
	addSearched: (title) => `„${title}“ hinzufügen`,
	resetFilters: 'Filter zurücksetzen',
	emptyTitle: 'Noch nichts im Regal',
	emptyText: 'Titel und Ort reichen, den Rest kannst du später ergänzen.',
	noLocationTitle: 'Leg zuerst einen Ort an',
	noLocationText: 'Das ist der Ort, an dem dein Regal steht, zum Beispiel „Zuhause“. Weitere kannst du später hinzufügen.',
	locationName: 'Name des Orts',
	addLocation: 'Ort hinzufügen'
};

export const game: Texts['game'] = {
	players: 'Personen',
	playingTime: 'Spielzeit',
	complexity: 'Komplexität',
	recommended: 'Empfohlene Personenzahl',
	categories: 'Kategorien',
	tags: 'Stichwörter',
	style: 'Spielgefühl',
	start: 'Einstieg',
	explainers: 'Erklärt’s',
	age: 'Alter',
	edition: 'Ausgabe',
	bggRating: 'BGG-Wertung',
	links: 'Links',
	rules: 'Regeln',
	rulesOf: (expansion) => `Regeln: ${expansion}`,
	editOf: (expansion) => `Ändern: ${expansion}`,

	estimatedMark: '(geschätzt)',
	estimatedNote: '* geschätzt',
	looksRight: 'Stimmt so',
	looksRightFacts: (facts) => `Stimmt so: ${facts.join(', ')}`,
	factsConfirmed: (facts) => `Bestätigt: ${facts.join(', ')}`,

	archived: 'Im Archiv, nicht mehr im Regal.',
	about: 'Mehr zum Spiel',
	expansions: 'Erweiterungen',
	noExpansions: 'Keine',
	addExpansion: 'Erweiterung hinzufügen',
	plays: 'Partien',
	latestPlays: 'Letzte Partien',
	played: ({ count: plays, rank, of }) => `${count.plays(plays)}, Platz ${rank} von ${of}`,
	neverPlayed: 'Noch nie',
	playedBefore: 'Schon vor der App, noch keine Partie eingetragen',
	noPlay: 'Noch keine Partie eingetragen',
	locations: (count) => (count > 1 ? 'Orte' : 'Ort'),
	nowAt: ({ title, location }) => `„${title}“ steht jetzt hier: ${location}`,
	noLongerAt: ({ title, location }) => `„${title}“ steht nicht mehr hier: ${location}`
};
