import { count } from './games.js';
import { formats } from './formats.js';
import { weekdayOf } from '../formats.js';

const outcome = { great: 'Great', okay: 'Okay', didnt_fit: 'Didn’t fit' };
const reason = {
	wrong_group: 'Wrong group',
	too_many_players: 'Too many players',
	too_few_players: 'Too few players',
	too_long: 'Too long',
	too_complicated: 'Too complicated',
	wrong_mood: 'Wrong mood'
};
/** Inside a line the answers are in lower case. */
const inLine = {
	great: 'great',
	okay: 'okay',
	didnt_fit: 'didn’t fit',
	wrong_group: 'wrong group',
	too_many_players: 'too many players',
	too_few_players: 'too few players',
	too_long: 'too long',
	too_complicated: 'too complicated',
	wrong_mood: 'wrong mood'
};
interface Answer {
	outcome: keyof typeof outcome;
	reasons: (keyof typeof reason)[];
}
/** The first names and how many are left out. */
interface Shortened {
	names: string[];
	more: number;
}

const expansionsUsed = (names: string[]) => `plus ${formats.and(names)}`;
const company = ({ names, more }: Shortened) => (more ? `${names.join(', ')} and ${more} more` : names.join(', '));

export const plays = {
	outcome,
	reason,
	/** “plus Cities and Leaders”: the expansions of a play. */
	expansionsUsed,
	/** “Didn’t fit, too many players”: how a play went. */
	answer: ({ outcome: answer, reasons }: Answer) => [outcome[answer], ...reasons.map((one) => inLine[one])].join(', '),
	/** “6 players: didn’t fit, too many players” */
	answerOfTable: ({ players, outcome: answer, reasons }: Answer & { players: number }) =>
		`${players} ${players === 1 ? 'player' : 'players'}: ${[answer, ...reasons].map((one) => inLine[one]).join(', ')}`,
	wonTogether: 'Won together',
	lostTogether: 'Lost together',
	/** “Anna and Ben won” */
	winners: ({ names, more }: Shortened) => `${more ? company({ names, more }) : formats.and(names)} won`,
	/** “Anna, Ben, Jonas”: everybody at the table; it only ever stands after “with”. */
	company,
	withCompany: (company: string) => `with ${company}`,
	/** “Home, with Anna, plus Leaders”: a play in one line; whatever is not known is empty. */
	line: ({ location, company, expansions }: { location: string | null; company: string; expansions: string[] }) =>
		[location, company && `with ${company}`, expansions.length > 0 && expansionsUsed(expansions)]
			.filter(Boolean)
			.join(', ')
};

export const diary = {
	title: 'Diary',
	log: 'Log a play',
	/** The same beside the title of the page; it is still read out as `log`. */
	logShort: 'Log a play',
	/** `listed` are the plays of the month in the list so far; it may be fewer than all. */
	month: ({ plays, listed }: { plays: number; listed: number }) =>
		plays > listed ? `${count.plays(plays)}, ${listed} of them in the list` : count.plays(plays),
	/** “Mon, 14 December” */
	day: (day: string) => `${formats.weekdays[weekdayOf(day)]}, ${formats.dayOfMonth(day)}`,
	showOlder: 'Show older',
	emptyTitle: 'No play logged yet',
	emptyText: 'Game and date are enough. Every play also adds to your stats.',
	noGameText: 'For that you first need a game on the shelf.'
};

export const playForm = {
	logTitle: 'Log a play',
	logged: 'Play logged',
	editTitle: 'Edit play',
	deleteQuestion: 'Delete this play?',
	deleted: 'Play deleted.',
	savedBeforeRestored:
		'This play was already saved. These are your new details. They only count once you choose “Save”.',
	/** The same after the form was left. */
	savedBeforeLeft: 'This play was already saved, but without your last change.',
	savedBefore: 'This play was already saved, but without your last change. Add it here.',
	game: 'Game',
	chooseGame: 'Choose a game',
	expansions: 'Which expansions?',
	date: 'Date',
	elsewhere: 'Somewhere else …',
	noLocation: 'No location',
	place: 'Where?',
	placeHint: 'For a game you took along, for example “At Alex’s”.',
	company: 'Who played? (optional)',
	companyHint: 'Choose people or type any name.',
	addGuest: (name: string) => `Add “${name}” as a guest`,
	addPlayer: (name: string) => `Add “${name}” to People`,
	newPlayer: 'new',
	guest: 'guest',
	/** Only read out. */
	guestAdded: (name: string) => `${name} added as a guest.`,
	playerAdded: (name: string) => `${name} will be added to People.`,
	askTogether: 'Did you win?',
	askWinners: 'Who won?',
	askOutcome: 'How was it today?',
	askReasons: 'What was it?',
	note: 'Note (optional)'
};
