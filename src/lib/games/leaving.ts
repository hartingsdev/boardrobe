// Runs in the browser.

let intended = false;

/**
 * Loads another page as a whole, or with `null` this one again, where the app itself has to: to sign in, or for another
 * language. The entries are kept as a draft, so `LeaveGuard` lets it pass and the browser asks nothing.
 */
export function leaveFor(url: string | null): void {
	intended = true;
	// The page may stay after all, for example without a connection. Then the next time is a new decision.
	addEventListener('beforeunload', () => setTimeout(() => (intended = false)), { once: true });
	if (url === null) location.reload();
	else location.assign(url);
}

export const isLeavingIntended = (): boolean => intended;
