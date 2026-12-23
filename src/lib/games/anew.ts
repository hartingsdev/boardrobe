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
