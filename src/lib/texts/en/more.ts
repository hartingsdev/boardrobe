import { count } from './games.js';

/** The names of a list, cut after three of more than four. */
const some = (names: string[]) =>
	names.length <= 4 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;

export const more = {
	shelf: 'Your shelf',
	locations: 'Where your games are',
	locationsText: ({ names, games }: { names: string[]; games: number }) =>
		names.length ? `${some(names)}: ${count.games(games)}` : 'No place yet',
	categories: 'Categories',
	tags: 'Tags',
	labelsText: (names: string[]) => some(names) || 'None yet',
	archive: 'Archive',
	archiveText: (games: number) => (games ? `${count.games(games)} no longer on your shelf` : 'Games that left your shelf'),
	company: 'Who you play with',
	players: 'People',
	playersText: (names: string[]) => some(names) || 'Nobody added yet',
	account: 'Your account',
	access: 'Connect agent',
	accessText: 'Add games from a photo or by chatting',
	export: 'Save a copy',
	exportText: 'Download everything you entered',
	whatsNewText: 'What the last update brought',
	about: 'About and licences',
	aboutText: 'Source code and the software it uses',
	/** The languages themselves are always written in their own language. */
	language: { label: 'Language', browser: 'Follow browser', save: 'Save language' },
	signOut: 'Sign out',
	version: ({ app, version }: { app: string; version: string }) => `${app} ${version}`
};

/** The lists of things that only have a name. */
const added = (name: string) => `“${name}” has been added.`;
const deleteQuestion = (name: string) => `Delete “${name}”?`;
export const named = { added };

export const locations = {
	new: 'New location',
	add: 'Add location',
	intro: 'Places where your games are kept. Games outside the main location show their place below the poster.',
	emptyTitle: 'No location yet',
	emptyText: 'Start with the place where most of your games are kept, for example “Home”.',
	deleteQuestion: ({ name }: { name: string; games: number }) => deleteQuestion(name),
	facts: ({ isMain, games }: { isMain: boolean; games: number }) =>
		isMain ? `Main location, ${count.games(games)}` : count.games(games),
	makeMain: 'Make main location',
	nowMain: (name: string) => `“${name}” is now the main location.`
};

export const players = {
	new: 'New player',
	add: 'Add player',
	intro:
		'Who plays regularly. They are suggested whenever you log a play. Guests who only join once are named while logging the play and don’t appear here.',
	emptyTitle: 'Nobody added yet',
	emptyText: 'Everyone listed here is suggested when you log a play.',
	deleteQuestion: ({ name }: { name: string; games: number }) => deleteQuestion(name),
	retireText: 'No longer plays regularly? Old plays keep the name, and you can undo it at any time.',
	retire: 'Take off the list',
	retired: (name: string) => `“${name}” is no longer on the list.`,
	former: 'No longer on the list',
	restore: 'Put back',
	restoreNamed: (name: string) => `Put back: ${name}`,
	restored: (name: string) => `“${name}” is back on the list.`
};

const merge = {
	into: 'Merge into',
	merge: 'Merge',
	mergeQuestion: ({ name, into }: { name: string; into: string }) => `Merge “${name}” into “${into}”? This can’t be undone.`,
	confirmMerge: 'Yes, merge',
	merged: ({ name, into }: { name: string; into: string }) => `“${name}” has been merged into “${into}”.`
};

/** Categories and tags share a page; each has its own sentences, because not every language only swaps the noun. */
export const labels = {
	category: {
		...merge,
		title: 'Categories',
		new: 'New category',
		add: 'Add category',
		intro:
			'What kind of games you have, in broad terms. You can also create new ones directly while filling in a game.',
		emptyTitle: 'No category yet',
		emptyText: 'Start with a kind of game you often look for, for example “Family”.',
		deleteQuestion: ({ name, games }: { name: string; games: number }) =>
			games === 0
				? deleteQuestion(name)
				: `${deleteQuestion(name)} ${count.games(games)} will lose this category. No game is deleted.`,
		mergeHint: (name: string) => `Its games get the other category, and “${name}” disappears. This can’t be undone.`,
		choose: 'Choose a category'
	},
	tag: {
		...merge,
		title: 'Tags',
		new: 'New tag',
		add: 'Add tag',
		intro:
			'Whatever else you want to find again, for example how a game works or what it is about. You can also create new ones directly while filling in a game.',
		emptyTitle: 'No tag yet',
		emptyText: 'Start with something several of your games share, for example “Drafting”.',
		deleteQuestion: ({ name, games }: { name: string; games: number }) =>
			games === 0
				? deleteQuestion(name)
				: `${deleteQuestion(name)} ${count.games(games)} will lose this tag. No game is deleted.`,
		mergeHint: (name: string) => `Its games get the other tag, and “${name}” disappears. This can’t be undone.`,
		choose: 'Choose a tag'
	}
};

export const archive = {
	title: 'Archive',
	intro: 'These games are no longer on the shelf. Their plays stay in the diary.',
	emptyTitle: 'The archive is empty',
	emptyText: 'When you give away a game you have already played, you can archive it under “Edit” on its page.',
	noPlay: 'No play logged',
	lastLocation: (location: string) => `Last location: ${location}`,
	restore: 'Restore',
	restoreNamed: (title: string) => `Restore: ${title}`,
	restored: ({ title, location }: { title: string; location: string }) => `“${title}” is back on the shelf: ${location}`,
	/** One sentence with a link in it. */
	needsLocation: { before: 'To restore it, you first need a ', link: 'location', after: '.' }
};

export const exporting = {
	title: 'Save a copy',
	text: 'One file with everything you entered: places, people, games including the archive, and all plays. It is in JSON format, so other programs can read it. Your keys and your links for sharing are not in it, and for your own pictures it only says which games have one.',
	download: 'Download file'
};

export const about = {
	title: 'About and licences',
	licence: ({ app, licence }: { app: string; licence: string }) =>
		`${app} is free software under the ${licence}. Anybody may use and change it; whoever passes it on, or lets others use it over a network, has to offer the source of their version under the same licence.`,
	source: 'Source code and licence text',
	packages: 'Software it uses',
	packagesText: (app: string) =>
		`${app} is built with the open source packages below. Each keeps its own licence and copyright notice. The fonts are under the SIL Open Font License.`,
	packageCount: (count: number) => `${count} packages`
};
