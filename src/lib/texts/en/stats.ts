import { count } from './games.js';

export const stats = {
	title: 'Stats',
	lists: {
		most: 'Most played',
		longest: 'Not played for a while',
		never: 'Never played',
		open: 'No play logged yet'
	},
	rank: (rank: number) => `Rank ${rank}`,
	/** In front of a row of the list. */
	place: (rank: number) => `${rank}.`,
	daysAgo: (days: number) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`),
	winsOf: ({ won, plays }: { won: number; plays: number }) => `${won} of ${plays}`,
	openText: 'Select games and say whether you had already played them before you started using the app.',
	allPlayed: 'Every game has been on the table.',
	showAll: (total: number) => `Show all ${total} games`,
	wins: 'Who won',
	winsText: 'Plays won, out of everybody’s own plays with a recorded result.',
	selectFirst: 'Select some games first.',
	markedPlayed: (games: number) => `${count.games(games)}: played before`,
	markedNever: (games: number) => `${count.games(games)}: never played`,
	selectAll: 'Select all',
	selectNone: 'Select none',
	selected: (games: number) => `${count.games(games)} selected`,
	clearSelection: 'Clear selection',
	allSorted: 'All sorted.',
	playedBefore: 'Played before',
	neverPlayed: 'Never played',
	emptyTitle: 'Nothing to count yet',
	emptyText: 'Add a game first, then log your first play.',
	firstPlayTitle: 'Log your first play',
	firstPlayText: 'Then you will see here what you play most and what has been waiting on the shelf for a long time.'
};
