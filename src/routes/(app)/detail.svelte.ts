import { createContext, type Snippet } from 'svelte';

/** Platz für den Inhalt der rechten Spalte. Das Layout legt ihn an, Seiten füllen ihn. */
export class DetailSlot {
	content = $state.raw<Snippet | undefined>();
	/** Nicht reaktiv: Beim Abbau einer Seite liefert Svelte für `content` noch den alten Wert. */
	#owner: object | undefined;

	/** Belegt den Platz; das Ergebnis gibt ihn frei, falls ihn nicht schon die nächste Seite hat. */
	fill(content: Snippet): () => void {
		const owner = {};
		this.#owner = owner;
		this.content = content;
		return () => {
			if (this.#owner === owner) this.content = undefined;
		};
	}
}

export const [getDetailSlot, setDetailSlot] = createContext<DetailSlot>();
