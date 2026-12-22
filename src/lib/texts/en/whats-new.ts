/**
 * What each version brings, for the people who use the app: plain words, only what they notice. Written by hand before
 * the release branch is created, the newest version first. scripts/release.ts runs this file on its own to refuse a
 * version without notes and to put them into the release on GitHub, so it imports nothing.
 */
export const notes = {
	'1.2.1': ['The page no longer jumps when you change the language.'],
	'1.2.0': [
		'Boardrobe now speaks German. Choose the language under “My stuff”.',
		'For really big groups: games and plays can now have up to 999 players.',
		'When a guest becomes one of your people, their plays count only once.',
		'If a game is changed in two places at once, both changes are kept.'
	]
} as const;

/** The version the app points people to until they have opened the page. */
export const newestNotes: string = Object.keys(notes)[0];

export const whatsNew = {
	title: 'What’s new',
	version: (version: string) => `Version ${version}`,
	/** Read out for the dot that points here. */
	unread: 'New',
	notes
};
