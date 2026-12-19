// Entwürfe: Eingaben, die eine abgelaufene Anmeldung oder eine verlorene Antwort überstehen. Sie liegen
// in `sessionStorage`, also nur in diesem Tab, je Formular einer, und gelten nur auf derselben Adresse
// und im selben Konto. Reine Logik ohne SvelteKit; die Ablage kann gesperrt sein, dann ist sie `null`.

const PREFIX = 'entwurf:';

export interface Place {
	account: number;
	/** Pfad und Suche der Seite, auf der das Formular steht. */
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

/** Legt die Eingaben ab; `false`, wenn der Browser das nicht zulässt. */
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

/** Beim Abmelden. */
export const clearDrafts = (storage: Storage | null): void => dropWhere(storage, () => true);

/** Nach der Anmeldung: Was ein anderes Konto hinterlassen hat, verschwindet. */
export const dropForeignDrafts = (storage: Storage | null, account: number): void =>
	dropWhere(storage, (entry) => entry?.account !== account);

/** Die Ablage dieses Tabs; schon der Zugriff kann verboten sein. */
export function tabStorage(): Storage | null {
	try {
		return sessionStorage;
	} catch {
		return null;
	}
}
