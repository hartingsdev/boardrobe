import { count } from './games.js';
import { formats } from './formats.js';
import { weekdayOf } from '../formats.js';
import type { Texts } from '../types.js';

type Plays = Texts['plays'];

/** Inside a line the answers are in lower case, except for the nouns. */
const inLine: Record<keyof Plays['outcome'] | keyof Plays['reason'], string> = {
	great: 'super',
	okay: 'ganz okay',
	didnt_fit: 'passte nicht',
	wrong_group: 'falsche Runde',
	too_many_players: 'zu viele Leute',
	too_few_players: 'zu wenige Leute',
	too_long: 'zu lang',
	too_complicated: 'zu kompliziert',
	wrong_mood: 'falsche Stimmung'
};
const outcome: Plays['outcome'] = { great: 'Super', okay: 'Ganz okay', didnt_fit: 'Passte nicht' };

const expansionsUsed = (names: string[]) => `plus ${formats.and(names)}`;
/** Always stands after “mit”, hence “weiteren”. */
const company: Plays['company'] = ({ names, more }) => {
	if (!more) return names.join(', ');
	return `${names.join(', ')} und ${more === 1 ? 'einer weiteren Person' : `${more} weiteren`}`;
};

export const plays: Plays = {
	outcome,
	reason: {
		wrong_group: 'Falsche Runde',
		too_many_players: 'Zu viele Leute',
		too_few_players: 'Zu wenige Leute',
		too_long: 'Zu lang',
		too_complicated: 'Zu kompliziert',
		wrong_mood: 'Falsche Stimmung'
	},
	expansionsUsed,
	answer: ({ outcome: answer, reasons }) => [outcome[answer], ...reasons.map((one) => inLine[one])].join(', '),
	answerOfTable: ({ players, outcome: answer, reasons }) =>
		`${players} ${players === 1 ? 'Person' : 'Personen'}: ${[answer, ...reasons].map((one) => inLine[one]).join(', ')}`,
	wonTogether: 'Zusammen gewonnen',
	lostTogether: 'Zusammen verloren',
	winners: ({ names, more }) => {
		if (more) {
			return `${names.join(', ')} und ${more === 1 ? 'eine weitere Person' : `${more} weitere`} haben gewonnen`;
		}
		return `${formats.and(names)} ${names.length === 1 ? 'hat' : 'haben'} gewonnen`;
	},
	company,
	withCompany: (company) => `mit ${company}`,
	line: ({ location, company, expansions }) =>
		[location, company && `mit ${company}`, expansions.length > 0 && expansionsUsed(expansions)]
			.filter(Boolean)
			.join(', ')
};

export const diary: Texts['diary'] = {
	title: 'Tagebuch',
	log: 'Partie eintragen',
	// On a phone there is no room for more beside “Tagebuch”.
	logShort: 'Eintragen',
	month: ({ plays, listed }) =>
		plays > listed ? `${count.plays(plays)}, ${listed} davon in der Liste` : count.plays(plays),
	day: (day) => `${formats.weekdays[weekdayOf(day)]}, ${formats.dayOfMonth(day)}`,
	showOlder: 'Ältere zeigen',
	emptyTitle: 'Noch keine Partie eingetragen',
	emptyText: 'Spiel und Datum reichen. Jede Partie zählt auch für deine Statistik.',
	noGameText: 'Dafür brauchst du erst ein Spiel im Regal.'
};

export const playForm: Texts['playForm'] = {
	logTitle: 'Partie eintragen',
	logged: 'Partie eingetragen',
	editTitle: 'Partie ändern',
	deleteQuestion: 'Diese Partie löschen?',
	deleted: 'Partie gelöscht.',
	savedBeforeRestored:
		'Diese Partie war schon gespeichert. Das hier sind deine neuen Angaben. Sie zählen erst, wenn du „Speichern“ wählst.',
	savedBeforeLeft: 'Diese Partie war schon gespeichert, aber ohne deine letzte Änderung.',
	savedBefore: 'Diese Partie war schon gespeichert, aber ohne deine letzte Änderung. Trag sie hier nach.',
	game: 'Spiel',
	chooseGame: 'Spiel wählen',
	expansions: 'Mit welchen Erweiterungen?',
	date: 'Datum',
	elsewhere: 'Woanders …',
	noLocation: 'Kein Ort',
	place: 'Wo?',
	placeHint: 'Für ein Spiel, das du mitgenommen hast, zum Beispiel „Bei Alex“.',
	company: 'Wer hat gespielt? (optional)',
	companyHint: 'Leute auswählen oder einen Namen eintippen.',
	addGuest: (name) => `„${name}“ als Gast dazu`,
	addPlayer: (name) => `„${name}“ zu deinen Leuten`,
	newPlayer: 'neu',
	guest: 'Gast',
	guestAdded: (name) => `${name} ist als Gast dabei.`,
	playerAdded: (name) => `${name} kommt zu deinen Leuten.`,
	askTogether: 'Habt ihr gewonnen?',
	askWinners: 'Wer hat gewonnen?',
	askOutcome: 'Wie war’s heute?',
	askReasons: 'Woran lag’s?',
	note: 'Notiz (optional)'
};
