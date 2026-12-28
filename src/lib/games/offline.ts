// Without a connection, SvelteKit cannot fetch the data of the next page and loads that page as a whole instead,
// which ends on the browser's error page. Here the app stays where it is and says why nothing happened.

/** A request of the app got no answer and nothing has arrived since. */
let unreachable = false;

/** For `handleError` of the client: `fetch` rejects with a `TypeError` when there is no connection. */
export function noteFailure(error: unknown): void {
	if (error instanceof TypeError) unreachable = true;
}

/** Call this when a page has arrived. */
export function noteArrival(): void {
	unreachable = false;
	asked = null;
}

/** The address a person is on the way to; only such a change of page is stopped. */
let asked: string | null = null;

/**
 * Says that the next change of page to `href` was asked for by a person. What the app does by itself, such as `goto`
 * after saving or closing a sheet, must go through: whoever called it waits for it and could neither go on nor again.
 * Links that are pressed are noticed here; call this where a link is followed later, as after a question.
 */
export function askedFor(href: string | null): void {
	asked = href;
}

let release: () => void;
let released = new Promise<void>((resolve) => (release = resolve));

/**
 * Resolves once a stopped change of page is over with. SvelteKit's own promise for it stays open for ever, so whoever
 * waits for a change of page to end has to wait for this one too.
 */
export const stayedPut = (): Promise<void> => released;

/**
 * Keeps a page that somebody asked for from being loaded as a whole while there is no connection, and calls `stayed`
 * instead. `underWay` says whether a change of page is still going on. Returns the function that stops this. Browsers without the Navigation API behave as before, and so does
 * the way back in all of them.
 */
export function stayWhenOffline(underWay: () => boolean, stayed: () => Promise<unknown>): () => void {
	if (!('navigation' in window)) return () => {};
	// Before the page handles the press: a button may follow it with `askedFor`. An arrow that closes a sheet is a
	// link only without JavaScript and carries `data-closes`.
	const press = (event: MouseEvent) => {
		const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
		// A press beside the links while one is under way, out of impatience, takes nothing back.
		if (!link && underWay()) return;
		// With a modifier the link opens elsewhere.
		const plain = !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
		askedFor(plain && link instanceof HTMLAnchorElement && !link.hasAttribute('data-closes') ? link.href : null);
	};
	const forget = () => askedFor(null);
	const keep = (event: NavigateEvent) => {
		if (event.destination.url !== asked) return;
		// Only what would replace the whole page with another one can fail this way.
		if (event.destination.sameDocument || event.navigationType === 'reload' || event.navigationType === 'traverse') return;
		if (!event.cancelable || (navigator.onLine && !unreachable)) return;
		event.preventDefault();
		forget();
		void stayed().finally(() => {
			release();
			released = new Promise((resolve) => (release = resolve));
		});
	};
	window.addEventListener('click', press, true);
	window.addEventListener('submit', forget, true);
	window.navigation.addEventListener('navigate', keep);
	return () => {
		window.removeEventListener('click', press, true);
		window.removeEventListener('submit', forget, true);
		window.navigation.removeEventListener('navigate', keep);
	};
}
