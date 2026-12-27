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
}

/**
 * Keeps a page from being loaded as a whole while there is no connection, and calls `stayed` instead. Returns the
 * function that stops this. Browsers without the Navigation API behave as before, and so does their way back.
 */
export function stayWhenOffline(stayed: () => void): () => void {
	if (!('navigation' in window)) return () => {};
	const keep = (event: NavigateEvent) => {
		// Only what would replace the whole page with another one can fail this way.
		if (event.destination.sameDocument || event.navigationType === 'reload' || event.navigationType === 'traverse') return;
		if (!event.cancelable || (navigator.onLine && !unreachable)) return;
		event.preventDefault();
		stayed();
	};
	window.navigation.addEventListener('navigate', keep);
	return () => window.navigation.removeEventListener('navigate', keep);
}
