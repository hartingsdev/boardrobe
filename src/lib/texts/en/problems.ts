import { common } from './common.js';
import { formats } from './formats.js';
import { lists as LISTS } from './game-form.js';
import { pictureProblems } from './pictures.js';

// Every error of the domain logic, of the input schemas (src/lib/shared/schemas.ts) and of the pages. REST and MCP always
// answer with the English sentence, so changing one here changes what programs get.

const and = formats.and;
/** “5” or “5 and 6”, with the verb that goes with it. */
const verb = (list: number[], one: string, many: string) => (list.length === 1 ? one : many);
const players = (count: number) => (count === 1 ? 'player' : 'players');
type List = keyof typeof LISTS;
interface Outside {
	counts: number[];
	list: List;
	limit: number;
}

const tooLong = (what: string) => (max: number) => `The ${what} is too long (at most ${max} characters).`;
const badLink = (what: string) => `The ${what} must be a complete address that starts with https:// or http://.`;
const oneOf = (what: string) => (choices: readonly string[]) => `The ${what} must be one of these: ${choices.join(', ')}.`;
const listOf = (what: string) => (choices: readonly string[]) =>
	`The ${what} must be a list of these: ${choices.join(', ')}.`;

export const problems = {
	// Whatever has a name
	nameMissing: 'Enter a name.',
	nameNotText: 'The name must be text.',
	nameTooLong: tooLong('name'),

	// A game
	gameNotObject: 'The game must be given as an object.',
	unknownField: (fields: string[]) => `Unknown field: ${fields.join(', ')}.`,
	titleMissing: 'Enter a title.',
	titleNotText: 'The title must be text.',
	titleTooLong: tooLong('title'),
	chooseLocation: 'Choose a location.',
	locationsNotList: 'The locations must be given as a list of ids.',
	locationsEmpty: 'A game needs at least one location.',
	locationsTooMany: (max: number) => `A game can have at most ${max} locations.`,
	locationNotInList: 'locationId has to be one of the locations in locationIds.',
	playerCount: 'The number of players must be a whole number from 1 to 999.',
	playerCountsNotList: 'The player counts must be a list.',
	playerCountsTooMany: (max: number) => `You can give at most ${max} player counts.`,
	playersBelowMinimum: ({ min, max }: { min: number; max: number }) =>
		`The maximum number of players (${max}) can’t be below the minimum (${min}).`,
	countsAboveMaximum: ({ counts, list, limit }: Outside) =>
		`${and(counts)} ${verb(counts, 'doesn’t', 'don’t')} fit “${LISTS[list]}”: the game allows at most ${limit} ${players(limit)}.`,
	maximumBelowCounts: ({ counts, list, limit }: Outside) =>
		`The maximum number of players (${limit}) doesn’t fit “${LISTS[list]}”, which includes ${and(counts)}. Remove ${verb(counts, 'it', 'them')} from that list or raise the number of players.`,
	countsBelowMinimum: ({ counts, list, limit }: Outside) =>
		`${and(counts)} ${verb(counts, 'doesn’t', 'don’t')} fit “${LISTS[list]}”: the game needs at least ${limit} players.`,
	minimumAboveCounts: ({ counts, list, limit }: Outside) =>
		`The minimum number of players (${limit}) doesn’t fit “${LISTS[list]}”, which includes ${and(counts)}. Remove ${verb(counts, 'it', 'them')} from that list or lower the number of players.`,
	countsInBothLists: (counts: number[]) =>
		`${and(counts)} ${verb(counts, 'is', 'are')} in both “${LISTS.bestPlayers}” and “${LISTS.poorPlayers}”. A player count belongs in only one of the lists.`,
	minutes: 'The playing time must be a whole number of minutes from 1 to 6000.',
	minutesBelowMinimum: ({ min, max }: { min: number; max: number }) =>
		`The longest playing time (${max} min) can’t be below the shortest (${min} min).`,
	complexity: 'The complexity must be light, medium or heavy.',
	complexityFollows: ({ weight, complexity }: { weight: number; complexity: 'light' | 'medium' | 'heavy' }) =>
		`The complexity follows from the number: ${weight} is ${complexity}. Change or remove the number instead.`,
	weight: 'The complexity number must be from 1 to 5.',
	categoriesNotList: 'The categories must be a list.',
	categoriesTooMany: (max: number) => `A game can have at most ${max} categories.`,
	tagsNotList: 'The tags must be a list.',
	tagsTooMany: (max: number) => `A game can have at most ${max} tags.`,
	mode: oneOf('mode'),
	feel: listOf('feel'),
	setupMinutes: 'The time to set up must be a whole number of minutes from 0 to 600.',
	explainMinutes: 'The time to explain the rules must be a whole number of minutes from 0 to 600.',
	explainersNotList: 'The players who can explain the rules must be given as a list of ids.',
	explainersTooMany: (max: number) => `You can give at most ${max} players who can explain the rules.`,
	newPlayersNotList: 'The new players must be given as a list of names.',
	editionNotText: 'The edition must be text.',
	editionTooLong: tooLong('edition'),
	year: 'The year must be a whole number from 1000 to 2100.',
	descriptionNotText: 'The description must be text.',
	descriptionTooLong: tooLong('description'),
	minAge: 'The minimum age must be a whole number from 1 to 99.',
	bggRating: 'The BoardGameGeek rating must be a number from 1 to 10.',
	ratedOnWithoutRating:
		'The day the rating was looked up only goes together with a rating. Give the rating as well or leave the day out.',
	ratedOnInFuture: 'The day the rating was looked up can’t be in the future.',
	bggUrl: badLink('BoardGameGeek link'),
	bggUrlTooLong: tooLong('BoardGameGeek link'),
	rulesUrl: badLink('link to the rules'),
	rulesUrlTooLong: tooLong('link to the rules'),
	noteNotText: 'The note must be text.',
	noteTooLong: tooLong('note'),
	color: 'The colour must be a number from 1 to 8.',
	motif: oneOf('motif'),
	playedBefore: '“Played before” must be yes, no or unknown.',
	estimated: (fields: readonly string[]) => `Only these fields can be estimated: ${fields.join(', ')}.`,
	estimatedTooMany: (max: number) => `The list of estimated fields is too long (at most ${max} entries).`,
	date: 'The date must be a valid day in the format YYYY-MM-DD.',
	gameMissing: 'This game doesn’t exist.',
	someGameMissing: 'At least one of the games doesn’t exist.',
	archivedGameMoved: 'An archived game can’t be moved. Restore it first.',
	restoreNeedsLocation: 'Choose a location for the game to go back to.',
	gameHasPlays: 'This game has plays. Archive it instead.',

	// An expansion
	expansionNotObject: 'The expansion must be given as an object.',
	expansionsNotList: 'The expansions must be given as a list.',
	expansionsTooMany: (max: number) => `You can give at most ${max} expansions.`,
	expansionMissing: 'This expansion doesn’t exist.',
	expansionNameTaken: (name: string) => `This game already has an expansion called “${name}”.`,
	/** An expansion given along with a new game; `problem` is its own error, a whole sentence. */
	inExpansion: ({ name, problem }: { name: string; problem: string }) => `“${name}”: ${problem}`,

	// Categories and tags
	categoryNotText: 'A category must be text.',
	categoryEmpty: 'A category can’t be empty.',
	categoryTooLong: (max: number) => `A category can have at most ${max} characters.`,
	categoryComma: 'A category can’t contain a comma. Give several categories as separate entries of the list.',
	categoryMissing: 'This category doesn’t exist.',
	/** `mergeable`: when renaming, the two can become one. */
	categoryTaken: ({ name, mergeable }: { name: string; mergeable: boolean }) =>
		`There is already a category called “${name}”.${mergeable ? ' You can merge the two.' : ''}`,
	categoryMergeItself: 'Choose another category to merge with.',
	tagNotText: 'A tag must be text.',
	tagEmpty: 'A tag can’t be empty.',
	tagTooLong: (max: number) => `A tag can have at most ${max} characters.`,
	tagComma: 'A tag can’t contain a comma. Give several tags as separate entries of the list.',
	tagMissing: 'This tag doesn’t exist.',
	tagTaken: ({ name, mergeable }: { name: string; mergeable: boolean }) =>
		`There is already a tag called “${name}”.${mergeable ? ' You can merge the two.' : ''}`,
	tagMergeItself: 'Choose another tag to merge with.',

	// Locations
	locationNotText: 'The location must be text.',
	locationNameMissing: 'Give the name of the location.',
	locationTooLong: tooLong('location'),
	locationMissing: 'This location doesn’t exist.',
	locationNameTaken: (name: string) => `There is already a location called “${name}”.`,
	locationInUse: 'There are still games at this location. Move them first.',

	// Players
	playerMissing: 'This player doesn’t exist.',
	/** `former`: somebody who was taken off the list has the name. */
	playerNameTaken: ({ name, former }: { name: string; former: boolean }) =>
		`There is already a player called “${name}”.${former ? ' It is no longer on the list, but still in old plays.' : ''}`,
	/** Renaming would turn a guest and a player of the same play into one person. */
	guestHasName: ({ name, title, playedOn }: { name: string; title: string; playedOn: string }) =>
		`A guest called “${name}” played “${title}” on ${formats.day(playedOn)} together with this player. Change that play first or choose another name.`,
	playerInPlays: 'This player appears in logged plays. Take them off the list instead; the plays keep the name.',

	// A play
	playNotObject: 'The play must be given as an object.',
	chooseGame: 'Choose a game.',
	playLocation: 'The location must be an id or empty.',
	placeNotText: 'The place must be text.',
	placeMissing: 'Say where you played, or leave the place out.',
	placeTooLong: tooLong('place'),
	locationAndPlace: 'Give either a location or the name of another place, not both.',
	playerNotId: 'A player must be given as an id.',
	playersNotList: 'The players must be given as a list of ids.',
	guestsNotList: 'The guests must be given as a list of names.',
	playersTooMany: (max: number) => `A play can have at most ${max} players.`,
	playExpansionsNotList: 'The expansions must be given as a list of ids.',
	playExpansionsTooMany: (max: number) => `A play can have at most ${max} expansions.`,
	playExpansionMissing: 'This expansion doesn’t exist for this game.',
	outcome: oneOf('outcome'),
	outcomeReasons: listOf('outcome reasons'),
	reasonsWithoutAnswer: 'Reasons only go with the answer “didn’t fit” (didnt_fit).',
	winnersNotList: 'The winners must be given as a list of names.',
	won: '“Won together” must be yes, no or empty.',
	winnersOfCooperative:
		'In a cooperative game everybody wins or loses together. Say whether you won instead of naming winners.',
	wonNotCooperative:
		'Only a cooperative game is won or lost together. Name the winners instead, or change the mode of the game.',
	winnerNotInPlay: (name: string) => `“${name}” is not in this play. Only people who played can win.`,
	requestId: 'The request id must be text with 8 to 100 characters.',
	playInFuture: 'A play can’t be in the future. Choose today or an earlier day.',
	playMissing: 'This play doesn’t exist.',

	// The account
	languageUnknown: 'This language doesn’t exist here. Choose one of the list.',

	// Keys
	keyMissing: 'This key doesn’t exist.',
	keyDayOver: 'This day is over. Pick today or a later one.',
	keyLifetime: 'Choose how long the key should work.',
	keyLastDay: 'Pick the last day on which the key should work.',

	// Links to the shelf
	linkMissing: 'This link doesn’t exist.',
	linkNoteTooLong: tooLong('note'),
	linkNameTooLong: tooLong('name'),
	linkLifetime: 'Choose how long the link should work.',
	linksTooMany: (max: number) => `You already have ${max} links. Delete one before you create another.`,
	/** For whoever opens a link that does not work. It says the same whatever the reason is. */
	linkUnavailable: 'This link has expired, was deleted or is incomplete. Ask whoever sent it to you.',

	...pictureProblems,

	// Pages
	signInFirst: 'Please sign in.',
	gone: 'This no longer exists.',
	reloadFirst: 'Reload the page and then try again.',
	requestTooLarge: 'The request is too large.',
	signInFailed: 'The sign-in failed or expired. Please sign in again.',
	signInUnavailable: 'The sign-in service is unavailable right now. Please try again later.',
	pageMissing: common.notFoundText,
	requestUnclear: 'The app doesn’t understand this request.',
	unexpected: common.unexpectedText
};
