// Runs in the browser. Counterpart of the script in src/app.html: that one records what somebody does
// before the page is ready, and here it is replayed.
import { tick } from 'svelte';

export interface EarlySubmit {
	form: HTMLFormElement;
	submitter: HTMLButtonElement | HTMLInputElement | null;
}

/**
 * What somebody chose before the page was ready. While hydrating, Svelte resets select lists to their
 * initial value, and a button with two states (`Toggle`) does not react at all yet.
 */
export type EarlyChoice =
	| { kind: 'select'; element: HTMLSelectElement; values: string[] }
	| { kind: 'check'; element: HTMLInputElement; checked: boolean }
	| { kind: 'toggle'; element: HTMLButtonElement; clicks: number };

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

	for (const choice of choices) {
		try {
			restore(choice);
		} catch (error) {
			report('An early choice', error);
		}
	}
	try {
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
