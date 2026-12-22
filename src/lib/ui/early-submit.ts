// Runs in the browser. Counterpart of the script in src/app.html: that one records what somebody does
// before the page is ready, and here it is replayed.
import { tick } from 'svelte';

export interface EarlySubmit {
	form: HTMLFormElement;
	submitter: HTMLButtonElement | HTMLInputElement | null;
}

/**
 * What somebody chose, typed or pressed before the page was ready. While hydrating, Svelte resets select lists and
 * fields without a binding to their initial value, and buttons do not react at all yet.
 */
export type EarlyChoice =
	| { kind: 'select'; element: HTMLSelectElement; values: string[] }
	| { kind: 'check'; element: HTMLInputElement; checked: boolean }
	| { kind: 'toggle'; element: HTMLButtonElement; clicks: number }
	/** Any other button that does not submit. */
	| { kind: 'press'; element: HTMLButtonElement }
	/** Typed text, and what the field held when it came from the server. */
	| { kind: 'text'; element: HTMLInputElement | HTMLTextAreaElement; value: string; served: string }
	/** Names confirmed in a `TokenField`; what is still being typed is in the field itself. */
	| { kind: 'names'; element: HTMLInputElement; names: string[] };

export interface EarlyState {
	/** Forms submitted early; `undefined` as soon as the page is ready (or has given up). */
	earlySubmits?: EarlySubmit[];
	earlyChoices?: EarlyChoice[];
}

/** Only the name of an error goes to the log: the message could contain names or notes. */
function report(what: string, error: unknown): void {
	console.error(`Form: ${what} could not be carried over (${error instanceof Error ? error.name : 'error'}).`);
}

function restore(choice: EarlyChoice): void {
	if (!choice.element.isConnected) return;
	if (choice.kind === 'toggle') {
		// Every early press would have flipped the state; what counts is whether their number was odd.
		if (choice.clicks % 2 === 1) choice.element.click();
		return;
	}
	if (choice.kind === 'press') {
		choice.element.click();
		return;
	}
	if (choice.kind === 'text') {
		const { element, value, served } = choice;
		if (element.value !== value) {
			// Neither typed nor from the server: a restored draft, which holds more than a few early letters.
			if (element.value !== served) return;
			element.value = value;
		}
		element.dispatchEvent(new Event('input', { bubbles: true }));
		return;
	}
	if (choice.kind === 'names') {
		// The field takes a list with commas apart and keeps the rest as text.
		const { element, names } = choice;
		element.closest('[data-early-names]')?.setAttribute('data-early-names', '');
		element.value = [...names, element.value].join(',');
		element.dispatchEvent(new Event('input', { bubbles: true }));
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
	// This way the state of the page follows too, as after an input by hand.
	for (const type of ['input', 'change']) choice.element.dispatchEvent(new Event(type, { bubbles: true }));
}

/**
 * While hydrating, Svelte writes the values of the fields again, and the browser then drops the selection: whoever had
 * selected a text to replace it would add to it instead. Call this before the fields are hydrated and the returned
 * function once that is done; both in the same task, so that no input comes in between.
 */
export function holdSelection(): () => void {
	const field = document.activeElement;
	if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return () => {};
	const { value, selectionStart: start, selectionEnd: end, selectionDirection: direction } = field;
	return () => {
		// Fields such as a date know no selection. A value from a draft is a different text.
		if (start === null || document.activeElement !== field || field.value !== value) return;
		if (field.selectionStart !== start || field.selectionEnd !== end) field.setSelectionRange(start, end, direction ?? undefined);
	};
}

/**
 * The page is ready: from now on `use:enhance` takes over, and the script in app.html lets forms and
 * inputs through. First the early choices come back, in the order in which they were made, and the
 * page takes them in (`wait`). Then the forms submitted early are sent, with the same button. An error
 * in one entry does not lose the others, and an error while taking them in does not hold them back
 * either.
 */
export async function releaseEarlySubmits(target: EarlyState, wait: () => Promise<void> = tick): Promise<void> {
	const submits = target.earlySubmits ?? [];
	const choices = target.earlyChoices ?? [];
	target.earlySubmits = undefined;
	target.earlyChoices = undefined;

	try {
		try {
			// Only once the page has settled can be seen what became of a typed text.
			if (choices.some(({ kind }) => kind === 'text')) await wait();
		} finally {
			for (const choice of choices) {
				try {
					restore(choice);
				} catch (error) {
					report('An early choice', error);
				}
			}
		}
		await wait();
	} finally {
		// If the page throws while taking them in (a handler with a bug), still no form stays locked and
		// none is left behind: the error goes on to the caller afterwards.
		for (const { form, submitter } of submits) {
			try {
				form.removeAttribute('aria-busy');
				if (submitter) submitter.disabled = false;
				if (form.isConnected) form.requestSubmit(submitter);
			} catch (error) {
				report('A form submitted early', error);
			}
		}
	}
}
