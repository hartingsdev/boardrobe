// Runs in the browser.

/** The topmost open dialog: nothing behind it can take the focus. */
export const topDialog = (): HTMLDialogElement | undefined =>
	[...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1);

/** What a dialog offers first: its way out. A dialog without `autofocus` starts there. */
export const firstIn = (dialog: HTMLElement): HTMLElement | null => dialog.querySelector('a[href], button');

/**
 * Whatever had the focus may be gone after an action, and with it the place in the page: the browser would start again at
 * the very top. Call this once the page shows the result. If the focus is lost, it goes to `next`, the neighbour of what
 * is gone, or without one to the start of the dialog or of the content. A focus that is still somewhere stays there.
 */
export function focusIfLost(next?: Element | null): void {
	if (document.activeElement && document.activeElement !== document.body) return;
	const dialog = topDialog();
	if (next instanceof HTMLElement && next.isConnected && (!dialog || dialog.contains(next))) {
		next.focus({ preventScroll: true });
		next.scrollIntoView({ block: 'nearest' });
	} else (dialog ? firstIn(dialog) : document.getElementById('content'))?.focus({ preventScroll: true });
}

/**
 * For the row of a list that is about to go, given by its link. Call this while it is still there; the result then finds
 * the row that has taken its place, or the one before it.
 */
export function neighbourOf(link: Element | null | undefined): () => Element | undefined {
	const rows = [...(document.getElementById('content')?.querySelectorAll('li a[href]') ?? [])];
	const at = link ? rows.indexOf(link) : -1;
	const others = at < 0 ? [] : [...rows.slice(at + 1), ...rows.slice(0, at).reverse()];
	return () => others.find((row) => row.isConnected);
}
