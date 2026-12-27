// A message link leads to a form that may be open already, for this or for something else. Only a form that is set up
// anew takes the inputs that were kept. The layout does that on arriving there, without loading the page as a whole,
// which would stop whatever is being sent and lose the other messages.

let wanted: string | null = null;

/** The page at `url` (path and search) is to be set up anew. */
export const wantAnew = (url: string): void => void (wanted = url);

/** Whether that is wanted for `url`. */
export const isWantedAnew = (url: string): boolean => wanted === url;

/** Whether that is wanted for `url`; only once. */
export function takeAnew(url: string): boolean {
	if (wanted !== url) return false;
	wanted = null;
	return true;
}

const asked = new WeakSet<object>();

/**
 * A page can have several guards, for example a form and the sheet around it. The first one that stops a navigation
 * asks about it, for all of them: `false` for the others. A second question would navigate without setting the page
 * up anew.
 */
export function firstToAsk(navigation: object): boolean {
	if (asked.has(navigation)) return false;
	asked.add(navigation);
	return true;
}
