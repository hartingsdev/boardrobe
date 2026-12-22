import type { Texts } from '#lib/texts/index.js';

/** Name of the app, the same in every language. */
export const appName = 'Boardrobe';

/** Path of the icon for sharing the shelf, in the list of games and under “My stuff”. */
export const SHARE_ICON = 'M12 15V4M7.5 8.5L12 4l4.5 4.5M5 12.5V20h14v-7.5';

/**
 * The sections of the app with their icons, for the frame around pages and the error page. `news`: a dot on “My stuff”
 * points to “What’s new”.
 */
export const nav = (t: Texts, news = false) => [
	{
		href: '/games',
		label: t.common.nav.games,
		icon: 'M5.5 4h4A1.5 1.5 0 0 1 11 5.5v13A1.5 1.5 0 0 1 9.5 20h-4A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4zM15.5 4h3A1.5 1.5 0 0 1 20 5.5v6a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 15.5 4zM14 17h6'
	},
	{
		href: '/diary',
		label: t.common.nav.diary,
		icon: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4'
	},
	{
		href: '/stats',
		label: t.common.nav.stats,
		icon: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5c0 3 1.5 4.5 3.8 4.8M16 6h3.5c0 3-1.5 4.5-3.8 4.8M12 13v4M8.5 20h7'
	},
	{
		href: '/more',
		label: t.common.area,
		dot: news ? t.whatsNew.unread : undefined,
		icon: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0zM4.5 20c.4-4 3.5-6 7.5-6s7.1 2 7.5 6'
	}
];
