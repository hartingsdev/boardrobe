import { count } from './games.js';
import { formats } from './formats.js';

/** What visitors see at the top of the shared page. */
const heading = (name: string | null) => (name ? `${name}’s games` : 'A shelf of games');

/** The page “Share your shelf” with the links. */
export const share = {
	title: 'Share your shelf',
	/** `links`: how many work right now. */
	entry: (links: number) =>
		links === 0 ? 'Show what you have with a link' : links === 1 ? '1 link works right now' : `${links} links work right now`,
	intro:
		'Whoever has the link sees your games with player counts and playing times, always up to date and without an account. Places, archive, plays, people and notes stay private. Nobody can change anything there.',
	note: 'Who is the link for?',
	noteHint: 'Only you see this, so that you recognise the link later.',
	lifetime: 'How long should the link work?',
	lifetimes: { '7': '7 days', '30': '30 days', none: 'No end' },
	untilDay: (day: string) => `Until ${formats.day(day)}. You can delete it at any time before that.`,
	untilDeleted: 'Until you delete it.',
	name: 'Which name should be at the top?',
	nameHint: `The page then says “${heading('Kim')}”. Without a name it says “${heading(null)}”.`,
	create: 'Create link',

	created: 'Your link is ready',
	copyNow: 'Copy or share it now. For security, the app won’t show it again.',
	send: 'Share',
	sendFailed: 'Sharing didn’t work. Copy the link instead.',
	copy: 'Copy link',
	done: 'Done',
	notCopied: 'You haven’t copied the link yet. Close it anyway?',
	closeAnyway: 'Close anyway',
	preview: 'See what others see',

	links: 'Your links',
	linksText: 'Lost a link? The app can’t show it again. Create a new one and delete the old one.',
	emptyTitle: 'No link yet',
	emptyText: 'Once you create one, you can see here how long it works, and delete it.',
	withoutNote: 'Link without a note',
	createdOn: (day: string) => `Created on ${formats.day(day)}`,
	worksUntil: (day: string) => `Works until ${formats.day(day)}`,
	worksForever: 'Doesn’t expire',
	expired: (day: string) => `Expired, worked until ${formats.day(day)}`,
	says: (name: string | null) => `At the top: “${heading(name)}”`,
	delete: 'Delete',
	deleteNamed: ({ title, created }: { title: string; created: string }) =>
		`Delete: ${title}, created on ${formats.day(created)}`,
	deleteQuestion: 'Delete this link for good? Whoever has it can no longer see your shelf from then on.',
	deleteExpiredQuestion: 'Remove this expired link from the list?',
	confirmDelete: 'Yes, delete',
	deleted: 'Link deleted. It no longer works.',
	deletedExpired: 'Link deleted.'
};

/** The page behind such a link, for people who may not know the app. */
export const shared = {
	heading,
	lead: (games: number) => `${count.games(games)}, sorted by playing time`,
	emptyTitle: 'Nothing on the shelf yet',
	emptyText: 'Have another look later. New games show up here by themselves.',
	sharedWith: (app: string) => `Shared with ${app}`,
	source: 'Source code',
	unavailable: 'No longer available'
};
