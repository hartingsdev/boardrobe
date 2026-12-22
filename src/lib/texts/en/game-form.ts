import { facts } from './games.js';
import { formats } from './formats.js';

/** The errors about these two lists name them as well (problems.ts). */
export const lists = { bestPlayers: 'Best with', poorPlayers: 'Not great with' };
const ESTIMATED = 'Estimated. If you change it, your value counts.';

/** The forms for a game and for an expansion. */
export const gameForm = {
	addTitle: 'Add game',
	added: (title: string) => `“${title}” is now on the shelf.`,
	editTitle: 'Edit game',
	editTitleOf: (title: string) => `Edit ${title}`,
	archive: 'Archive',
	archiveText: 'An archived game leaves the shelf. Its plays stay, and you can bring it back under “My stuff”.',
	archived: (title: string) => `“${title}” is now in the archive.`,

	/** The hint of a field that holds an estimate, after its own hint if it has one. */
	estimated: (hint?: string) => (hint ? `${hint} ${ESTIMATED}` : ESTIMATED),
	unseen: 'nothing visible',
	unseenError: 'Nobody can see one of the names. Remove the entry “nothing visible”.',

	title: 'Title',
	locations: (offered: number) => (offered > 1 ? 'Locations' : 'Location'),
	minPlayers: 'Minimum players',
	maxPlayers: 'Maximum players',
	minMinutes: 'Minimum minutes',
	maxMinutes: 'Maximum minutes',
	recommended: 'Recommended player count',
	/** `limited`: some numbers are ruled out by the player count of the box. */
	recommendedHint: (limited: boolean) =>
		`How many players does the game work best with, and how many is it not great with? This is not the same as the player count on the box.${limited ? ' Numbers outside the player count are locked.' : ''}`,
	lists,
	moved: ({ players, to, from }: { players: number; to: keyof typeof lists; from: keyof typeof lists }) =>
		`${players} is now under “${lists[to]}” and no longer under “${lists[from]}”.`,
	complexity: 'Complexity',
	complexityFollows: (complexity: keyof typeof facts.complexity) =>
		`Complexity: ${facts.complexity[complexity]}, from the number`,
	weight: 'Number from 1 to 5 (optional)',
	weightHint: 'As on BoardGameGeek, for example 2.27. Light, medium or heavy then follows from it.',
	categories: 'Categories',
	categoriesHint: 'What kind of game is it? Type to find one or to create a new one.',
	tags: 'Tags',
	tagsHint: 'Whatever else you want to find again, for example Drafting, Card game or Two-player.',
	filledIn: (count: number) => `${count} filled in`,

	styleGroup: 'How it plays',
	mode: 'Mode',
	feel: 'Feel',
	startGroup: 'Getting started',
	setupMinutes: 'Minutes to set up',
	explainMinutes: 'Minutes to explain',
	explainers: 'Who can explain the rules?',
	explainersHint: 'Type to find a player or to add a new one.',
	aboutGroup: 'Description, edition and links',
	description: 'Description',
	descriptionHint: 'One sentence: what is the game about?',
	edition: 'Edition',
	editionHint: 'For example Second Edition.',
	year: 'Year',
	minAge: 'Minimum age',
	bggRating: 'BoardGameGeek rating',
	bggRatingHint: 'From 1 to 10. Today is kept as the day it was looked up.',
	bggRatingHintSaved: (day: string) => `From 1 to 10, looked up on ${formats.day(day)}.`,
	bggUrl: 'Link to BoardGameGeek',
	rulesUrl: 'Link to the rules',
	pictureGroup: 'Picture and poster',
	motif: 'Motif',
	motifHint: 'Without a picture of your own, the poster is drawn.',
	motifAutomatic: 'Automatic, by tags',
	motifs: {
		mountains: 'Mountains',
		bird: 'Bird',
		planet: 'Planet',
		mars: 'Mars',
		tiles: 'Tiles',
		factory: 'Factory',
		castle: 'Castle',
		island: 'Island',
		agents: 'Agents',
		pyramid: 'Pyramid',
		crown: 'Crown',
		tree: 'Tree',
		dice: 'Dice',
		pencil: 'Pencil',
		meeples: 'Meeples',
		globe: 'Globe',
		cauldron: 'Cauldron',
		field: 'Field',
		moon: 'Moon',
		gem: 'Gem',
		train: 'Train'
	},
	colour: 'Colour',
	colourAutomatic: 'Automatic',
	/** The poster colours 1 to 8, in the order of `PALETTES` (src/lib/games/poster.ts). */
	colours: ['Yellow', 'Light blue', 'Orange', 'Night blue', 'Light green', 'Pink', 'Teal', 'Lilac'] as const,
	note: 'Note',
	playedBefore: 'Played before the app?'
};

export const expansionForm = {
	addTitle: 'Add expansion',
	added: (name: string) => `“${name}” added.`,
	editTitle: 'Edit expansion',
	editTitleOf: (name: string) => `Edit ${name}`,
	forGame: (title: string) => `For ${title}`,
	deleteQuestion: 'Delete this expansion? Plays in which it was used keep its name.',
	nameHint: 'Without the title of the game.',
	changes: 'What changes with it? Leave empty what stays the same.'
};
