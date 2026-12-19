// Läuft im Browser. Gegenstück zum Skript in src/app.html: Das hält fest, was jemand vor der
// Bereitschaft der Seite tut, und gibt es hier wieder.
import { tick } from 'svelte';

export interface EarlySubmit {
	form: HTMLFormElement;
	submitter: HTMLButtonElement | HTMLInputElement | null;
}

/**
 * Was jemand vor der Bereitschaft der Seite gewählt hat. Beim Hydratisieren setzt Svelte Auswahllisten
 * auf ihren Anfangswert zurück, und ein Knopf mit zwei Zuständen (`Toggle`) reagiert noch gar nicht.
 */
export type EarlyChoice =
	| { kind: 'select'; element: HTMLSelectElement; values: string[] }
	| { kind: 'check'; element: HTMLInputElement; checked: boolean }
	| { kind: 'toggle'; element: HTMLButtonElement; clicks: number };

export interface EarlyState {
	/** Früh abgeschickte Formulare; `undefined`, sobald die Seite bereit ist (oder aufgegeben hat). */
	earlySubmits?: EarlySubmit[];
	earlyChoices?: EarlyChoice[];
}

/** Nur der Name eines Fehlers kommt ins Protokoll: Die Meldung könnte Namen oder Notizen enthalten. */
function report(what: string, error: unknown): void {
	console.error(`Formular: ${what} ließ sich nicht übernehmen (${error instanceof Error ? error.name : 'Fehler'}).`);
}

function restore(choice: EarlyChoice): void {
	if (!choice.element.isConnected) return;
	if (choice.kind === 'toggle') {
		// Jeder frühe Druck hätte den Zustand umgeschaltet; es zählt, ob es eine ungerade Zahl war.
		if (choice.clicks % 2 === 1) choice.element.click();
		return;
	}
	if (choice.kind === 'select') {
		const { element, values } = choice;
		if (element.multiple) {
			for (const option of Array.from(element.options)) option.selected = values.includes(option.value);
		} else {
			element.value = values[0] ?? '';
		}
	} else {
		choice.element.checked = choice.checked;
	}
	// So folgt auch der Zustand der Seite, wie nach einer Eingabe von Hand.
	for (const type of ['input', 'change']) choice.element.dispatchEvent(new Event(type, { bubbles: true }));
}

/**
 * Die Seite ist bereit: Ab jetzt greift `use:enhance`, und das Skript in app.html lässt Formulare und
 * Eingaben durch. Zuerst kommen die frühen Auswahlen zurück, in der Reihenfolge, in der sie getroffen
 * wurden, und die Seite rechnet sie ein (`wait`). Dann gehen die früh abgeschickten Formulare ab,
 * mit derselben Schaltfläche. Ein Fehler bei einem Eintrag lässt die übrigen nicht verloren gehen,
 * und auch ein Fehler beim Einrechnen hält sie nicht zurück.
 */
export async function releaseEarlySubmits(target: EarlyState, wait: () => Promise<void> = tick): Promise<void> {
	const submits = target.earlySubmits ?? [];
	const choices = target.earlyChoices ?? [];
	target.earlySubmits = undefined;
	target.earlyChoices = undefined;

	for (const choice of choices) {
		try {
			restore(choice);
		} catch (error) {
			report('Eine frühe Auswahl', error);
		}
	}
	try {
		await wait();
	} finally {
		// Wirft die Seite beim Einrechnen (ein Handler, der einen Fehler hat), bleibt trotzdem kein Formular
		// gesperrt und keines liegen: Der Fehler geht danach weiter an den Aufrufer.
		for (const { form, submitter } of submits) {
			try {
				form.removeAttribute('aria-busy');
				if (submitter) submitter.disabled = false;
				if (form.isConnected) form.requestSubmit(submitter);
			} catch (error) {
				report('Ein früh abgeschicktes Formular', error);
			}
		}
	}
}
