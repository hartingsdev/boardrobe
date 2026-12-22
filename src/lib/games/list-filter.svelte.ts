import { afterNavigate, goto } from '$app/navigation';
import { page } from '$app/state';
import { filterQuery, parseFilter, type GameFilter } from '#lib/games/filter.js';

/**
 * The filters of a list of games, stored in the address of the page. Create it while a component is being set up, and
 * read `value`: during fast typing the address lags behind.
 */
export class ListFilter {
	value = $state.raw(parseFilter(page.url.searchParams));

	constructor() {
		afterNavigate(({ type }) => {
			// Links, Back and Forward bring their own filters; `goto` comes from here.
			if (type === 'link' || type === 'popstate') this.value = parseFilter(page.url.searchParams);
		});
	}

	set(change: Partial<GameFilter>): void {
		this.value = { ...this.value, ...change };
		void goto(page.url.pathname + filterQuery(this.value), { replace: true, reset: false });
	}
}
