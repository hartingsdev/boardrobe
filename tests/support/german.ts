// For tests/e2e/german.spec.ts: an account with data in German, and what a page shows that is not German.
import type { Page } from '@playwright/test';
import { OUTCOME_REASONS } from '../../src/lib/shared/types';
import { accountFor } from '../../src/lib/server/auth/session';
import { freshUser, keyFor, linkFor, provider, restOk, withDb } from './api';
import { germanWords, wordsOf } from './vocabulary';

export interface GermanData {
	user: string;
	/** Accounts with nothing, with only a location, and with one game without plays. */
	nothing: string;
	onlyLocation: string;
	oneGame: string;
	/** An account whose only game is for two to four and takes 45 minutes. */
	known: string;
	/** Everything filled in, much of it estimated, with expansions and plays. */
	full: number;
	/** Hardly anything known. */
	bare: number;
	coop: number;
	archived: number;
	expansion: number;
	play: number;
	player: number;
	location: number;
	category: number;
	/** Links to the full shelf and to an empty one. */
	shared: string;
	sharedEmpty: string;
}

/** Everything the tests enter. None of these words may be one of the interface, in either language. */
export const TITLES = { full: 'Cascadia', bare: 'Azul', coop: 'Pandemie', archived: 'Kniffel' };
const ENTERED = [
	...Object.values(TITLES),
	'Carcassonne Wingspan Dominion Catan Codenames Agricola Ohneleerzeichenaneinandergeschriebenertitel',
	'Keller Flur Wohnzimmer Zuhause Büro Balkon Alex Anna Ben Clara Dana Emil Jonas Maximiliane Theodora',
	'Drafting Kartenspiel Klassiker Familienrunde Sonderauflage Waldtiere Kaskade Flussläufe Knapp Schön Neuling Testschlüssel',
	'Familie Strategie Party Thematisch Abstrakt Kinder Konflikt Sammelspiel',
	'xyz azzul viele https example org Browser test',
	// Names of products, formats and licences
	'Boardrobe BoardGameGeek GNU Affero General Public License version SIL Open Font brb development',
	// Written in their own language on purpose
	'Deutsch English',
	'Kim Silvesterrunde'
];

/** A new user as after a first sign-in with a German browser; `keyFor` and `signInAs` find the account. */
export function germanUser(prefix: string): string {
	const user = freshUser(prefix);
	withDb((db) => accountFor(db, provider, `${user}-${process.pid}`, 'de'));
	return user;
}

export async function seedGerman(): Promise<GermanData> {
	const user = germanUser('german');
	const key = keyFor(user);
	const post = (path: string, body: unknown) => restOk(key, 'POST', path, body, 201);
	const location = (await post('/locations', { name: 'Zuhause' })).id;
	const cellar = (await post('/locations', { name: 'Keller' })).id;
	for (const name of ['Flur', 'Büro', 'Balkon']) await post('/locations', { name });
	const people: number[] = [];
	for (const name of ['Anna', 'Ben', 'Clara', 'Dana', 'Emil']) people.push((await post('/players', { name })).id);
	const former = (await post('/players', { name: 'Maximiliane Theodora' })).id;

	const { categories } = await restOk(key, 'GET', '/categories');
	const full = (
		await post('/games', {
			title: TITLES.full,
			locationIds: [location, cellar],
			edition: 'Sonderauflage',
			minPlayers: 1,
			maxPlayers: 7,
			minMinutes: 30,
			maxMinutes: 60,
			bestPlayers: [3, 4],
			poorPlayers: [7],
			year: 2020,
			description: 'Waldtiere, Flussläufe',
			minAge: 10,
			weight: 2.27,
			bggRating: 7.8,
			bggRatedOn: '2026-12-01',
			bggUrl: 'https://example.org/game',
			rulesUrl: 'https://example.org/rules.pdf',
			categories: ['Familie', 'Strategie'],
			tags: ['Drafting', 'Kartenspiel'],
			mode: 'competitive',
			feel: ['sociable', 'thinky', 'relaxed', 'tense'],
			setupMinutes: 5,
			explainMinutes: 15,
			explainerIds: people.slice(0, 2),
			note: 'Schön',
			estimated: ['weight', 'categories', 'mode', 'feel', 'setupMinutes', 'explainMinutes', 'minAge', 'year', 'minPlayers']
		})
	).id;
	const expansion = (await post(`/games/${full}/expansions`, { name: 'Kaskade', year: 2021, minPlayers: 2, maxPlayers: 8, maxMinutes: 60, rulesUrl: 'https://example.org/k.pdf' })).id;
	const bare = (await post('/games', { title: TITLES.bare, locationId: cellar })).id;
	const coop = (await post('/games', { title: TITLES.coop, locationId: location, mode: 'cooperative', minPlayers: 2, maxPlayers: 4, maxMinutes: 45, complexity: 'medium' })).id;
	const archived = (await post('/games', { title: TITLES.archived, locationId: location, minPlayers: 1 })).id;
	const others: [string, object][] = [
		['Carcassonne', { minPlayers: 2, maxPlayers: 5, maxMinutes: 30, playedBefore: true }],
		['Wingspan', { minPlayers: 2, maxPlayers: 5, maxMinutes: 90, complexity: 'heavy' }],
		['Dominion', { minPlayers: 2, maxMinutes: 30, complexity: 'light' }],
		['Codenames', { minPlayers: 4, playedBefore: false }],
		['Agricola', { maxPlayers: 4 }],
		['Catan', { minPlayers: 2, maxPlayers: 4, minMinutes: 60 }],
		['Ohneleerzeichenaneinandergeschriebenertitel', { minPlayers: 2, maxPlayers: 6, maxMinutes: 20 }]
	];
	for (const [title, more] of others) await post('/games', { title, locationId: location, ...more });

	const play = (
		await post('/plays', {
			gameId: full,
			playedOn: '2026-12-14',
			playerIds: people,
			guests: ['Jonas', 'Alex'],
			expansionIds: [expansion],
			outcome: 'didnt_fit',
			outcomeReasons: [...OUTCOME_REASONS],
			winners: ['Anna', 'Ben'],
			note: 'Knapp'
		})
	).id;
	await post('/plays', { gameId: full, playedOn: '2026-11-02', playerIds: [people[0], former], winners: ['Anna'], outcome: 'great', locationName: 'Wohnzimmer' });
	await post('/plays', { gameId: coop, playedOn: '2026-11-01', playerIds: [people[1]], won: false, outcome: 'okay' });
	await post('/plays', { gameId: coop, playedOn: '2026-10-30', won: true });
	await post('/plays', { gameId: archived, playedOn: '2026-03-02', playerIds: people });
	for (const id of [archived, (await post('/games', { title: 'Neuling', locationId: location })).id]) {
		await restOk(key, 'POST', `/games/${id}/archive`, {});
	}

	const onlyLocation = germanUser('german-location');
	await restOk(keyFor(onlyLocation), 'POST', '/locations', { name: 'Zuhause' }, 201);
	const oneGame = germanUser('german-game');
	const single = keyFor(oneGame);
	const shelf = (await restOk(single, 'POST', '/locations', { name: 'Zuhause' }, 201)).id;
	await restOk(single, 'POST', '/games', { title: TITLES.bare, locationId: shelf }, 201);
	const known = germanUser('german-known');
	const knownKey = keyFor(known);
	const place = (await restOk(knownKey, 'POST', '/locations', { name: 'Zuhause' }, 201)).id;
	await restOk(knownKey, 'POST', '/games', { title: TITLES.bare, locationId: place, minPlayers: 2, maxPlayers: 4, maxMinutes: 45, poorPlayers: [4] }, 201);
	const shared = linkFor(user, { note: 'Silvesterrunde', shownName: 'Kim' });
	// Two without a note from the same day: their titles have the time.
	linkFor(user, { lifetime: '7' });
	linkFor(user, { lifetime: 'none' });
	const nothing = germanUser('german-nothing');
	const sharedEmpty = linkFor(nothing);
	return {
		shared,
		sharedEmpty,
		user,
		known,
		nothing,
		onlyLocation,
		oneGame,
		full,
		bare,
		coop,
		archived,
		expansion,
		play,
		player: people[3],
		location: cellar,
		category: categories[0].id
	};
}

/** Runs in the browser: everything people see, hear or find in the title of the tab, piece by piece. */
function shownTexts(): string[] {
	const found = [document.title];
	const visible = (element: Element | null) => element?.checkVisibility({ visibilityProperty: true }) ?? false;
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	while (walker.nextNode()) {
		const parent = walker.currentNode.parentElement!;
		// Commands and addresses to copy are the same in every language. The options of a closed list are shown on opening it.
		if (parent.closest('script, style, code, pre')) continue;
		if (visible(parent) || visible(parent.closest('select'))) found.push(walker.currentNode.nodeValue ?? '');
	}
	for (const element of document.querySelectorAll('*')) {
		if (!visible(element)) continue;
		for (const name of ['aria-label', 'aria-description', 'aria-placeholder', 'aria-valuetext', 'aria-roledescription', 'placeholder', 'title', 'alt']) {
			const text = element.getAttribute(name);
			if (text) found.push(text);
		}
	}
	return found.map((text) => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

let known: Set<string> | undefined;

/**
 * The texts of the page with a word that neither the German catalogue nor the test data contains, with that word.
 * Blind spot: an English word that also occurs in the German catalogue (“Tag”, “Start”, “Filter”, “in”) passes, so a
 * leftover text consisting only of such words is not found. The type check and leftover-texts.test.ts cover part of that.
 */
export async function notGerman(page: Page): Promise<string[]> {
	known ??= new Set([...germanWords(), ...ENTERED.flatMap(wordsOf)]);
	const texts = await page.evaluate(shownTexts);
	return texts.flatMap((text) => {
		const strange = wordsOf(text).filter((word) => !known!.has(word));
		return strange.length ? [`${strange.join(', ')} in: ${text}`] : [];
	});
}

/** Runs in the browser: whatever is wider than the place it has, and controls lower than `tap`. As in layout.spec.ts. */
export function layoutFaults(tap: number): string[] {
	const faults: string[] = [];
	const name = (element: Element) => `${element.tagName.toLowerCase()} “${(element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}”`;
	const visible = (element: Element) => {
		const box = element.getBoundingClientRect();
		return (element as HTMLElement).checkVisibility({ visibilityProperty: true }) && box.width > 1 && box.height > 1;
	};
	for (const element of document.querySelectorAll('*')) {
		const page = element === document.documentElement || element === document.body || element.tagName === 'MAIN';
		if (!page && (!visible(element) || getComputedStyle(element).overflowX === 'visible')) continue;
		if (element.scrollWidth > element.clientWidth + 1) faults.push(`${name(element)}: ${element.scrollWidth} px in ${element.clientWidth}`);
	}
	for (const element of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]')) {
		if (!visible(element)) continue;
		const all = [element, ...Array.from((element as HTMLInputElement).labels ?? [])].filter(visible);
		const height = Math.max(...all.map((one) => one.getBoundingClientRect().height));
		if (height < tap - 0.5) faults.push(`${name(element)}: ${Math.round(height)} px high`);
		// The chosen option of a closed list is cut off without a trace.
		if (element instanceof HTMLSelectElement && !element.multiple) {
			const style = getComputedStyle(element);
			const pen = document.createElement('canvas').getContext('2d')!;
			pen.font = style.font;
			const needed = pen.measureText(element.selectedOptions[0]?.label ?? '').width;
			const room = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
			if (needed > room + 1) faults.push(`select “${element.selectedOptions[0].label}”: ${Math.ceil(needed)} px in ${Math.floor(room)}`);
		}
		// A text that sticks out of its button is not caught by the scrolling above.
		if (!element.matches('a, button') || getComputedStyle(element).display === 'inline') continue;
		const { left, right } = element.getBoundingClientRect();
		const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		while (texts.nextNode()) {
			if (!visible(texts.currentNode.parentElement!)) continue;
			const range = document.createRange();
			range.selectNodeContents(texts.currentNode);
			const box = range.getBoundingClientRect();
			if (box.width > 0 && (box.left < left - 1 || box.right > right + 1)) faults.push(`${name(element)}: text wider than the button`);
		}
	}
	return faults;
}
