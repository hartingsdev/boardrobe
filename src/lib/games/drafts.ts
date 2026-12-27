// Drafts: inputs that survive an expired sign-in or a lost response. They are kept in
// `sessionStorage`, so only in this tab, one per form, and only apply at the same address and in the
// same account. Pure logic without SvelteKit; the storage can be blocked, then it is `null`.

const PREFIX = 'draft:';

export interface Place {
	account: number;
	/** Path and search of the page the form is on. */
	url: string;
}
interface Entry extends Place {
	values: unknown;
}

function parse(text: string | null): Entry | null {
	try {
		return JSON.parse(text ?? 'null') as Entry | null;
	} catch {
		return null;
	}
}

/** Stores the inputs; `false` if the browser does not allow it. */
export function writeDraft(storage: Storage | null, form: string, place: Place, values: unknown): boolean {
	if (!storage) return false;
	try {
		storage.setItem(PREFIX + form, JSON.stringify({ ...place, values } satisfies Entry));
		return true;
	} catch {
		return false;
	}
}

export function readDraft<T>(storage: Storage | null, form: string, place: Place): T | null {
	const entry = parse(storage?.getItem(PREFIX + form) ?? null);
	return entry?.account === place.account && entry.url === place.url ? (entry.values as T) : null;
}

/** An addition that could not be saved, with the number it was sent as. */
export interface Kept<T> {
	number: number;
	values: T;
}

/**
 * The additions kept under `name`, the one that failed last at the end. Each one is another game, play or name, so
 * they are all kept, not only the newest.
 */
export const readKept = <T>(storage: Storage | null, name: string, place: Place): Kept<T>[] =>
	readDraft<Kept<T>[]>(storage, name, place) ?? [];

/** Stores them, or removes the entry if none is left; `false` if the browser does not allow it. */
export function writeKept<T>(storage: Storage | null, name: string, place: Place, kept: Kept<T>[]): boolean {
	if (kept.length) return writeDraft(storage, name, place, kept);
	dropDraft(storage, name);
	return true;
}

export function dropDraft(storage: Storage | null, form: string): void {
	storage?.removeItem(PREFIX + form);
}

function dropWhere(storage: Storage | null, unwanted: (entry: Entry | null) => boolean): void {
	if (!storage) return;
	const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '');
	for (const key of keys) {
		if (key.startsWith(PREFIX) && unwanted(parse(storage.getItem(key)))) storage.removeItem(key);
	}
}

/** When signing out. */
export const clearDrafts = (storage: Storage | null): void => dropWhere(storage, () => true);

/** After signing in: whatever another account left behind disappears. */
export const dropForeignDrafts = (storage: Storage | null, account: number): void =>
	dropWhere(storage, (entry) => entry?.account !== account);

/** The storage of this tab; even accessing it can be forbidden. */
export function tabStorage(): Storage | null {
	try {
		return sessionStorage;
	} catch {
		return null;
	}
}
