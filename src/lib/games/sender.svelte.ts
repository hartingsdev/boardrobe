import { askedFor } from '#lib/games/offline.js';
import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '$app/forms';
import { fieldErrors, onCorrection, without, type Rejection } from '#lib/games/corrections.js';
import { arrived, handleProblem, reloadedForLanguage, reportUnsaved, type Draft } from '#lib/games/submit.js';
import type { Texts } from '#lib/texts/index.js';

type Done = (result: Extract<ActionResult, { type: 'success' | 'redirect' }>) => void | Promise<void>;

/** Submits the forms of a component in the background, one after another, and remembers the problem. */
export class Sender {
	busy = $state(false);
	/** Why it did not work and, if known, at which field. */
	problem = $state.raw<Rejection | null>(null);

	readonly #t: Texts;
	constructor(t: Texts) {
		this.#t = t;
	}

	/** For `{@attach …}` at the form: the message at a field goes as soon as the field is changed. */
	readonly corrections = onCorrection((fields) => {
		if (this.problem?.field) this.problem = without(this.problem, fields);
	});

	/** The message for one of these fields, otherwise nothing. */
	at(...fields: string[]): string | undefined {
		if (!this.problem) return undefined;
		const errors = fieldErrors(this.problem);
		return errors[fields.find((field) => field in errors) ?? ''];
	}

	/** A message that has no place among `fields`, to show for the form as a whole. */
	elsewhere(...fields: string[]): string | null {
		if (!this.problem?.field) return this.problem?.message ?? null;
		return Object.entries(fieldErrors(this.problem)).find(([field]) => !fields.includes(field))?.[1] ?? null;
	}

	/**
	 * For `use:enhance`; `done` runs after success, and until it is finished `busy` stays set. If the form was left in the
	 * meantime, `done` has to look at `draft.left`; a problem is then reported wherever somebody is now.
	 */
	send(done: Done, draft?: Draft): SubmitFunction {
		return ({ cancel }) => {
			if (this.busy) return cancel();
			this.busy = true;
			this.problem = null;
			// Already now: if the response is lost, the inputs also survive a reload.
			draft?.save();
			const answered = draft?.sending();
			return async ({ result, formElement }) => {
				try {
					if (draft) await arrived();
					answered?.();
					if (draft?.left && (result.type === 'error' || result.type === 'failure')) {
						reportUnsaved(this.#t, result, draft);
						return;
					}
					if (result.type === 'error') {
						const { failedKept, failedLater } = this.#t.common;
						const message = handleProblem(this.#t, result, draft ? failedKept : failedLater, draft);
						this.problem = message === null ? null : { message, field: null };
						return;
					}
					if (result.type === 'failure' && reloadedForLanguage(result.data?.language, draft)) return;
					draft?.clear();
					if (result.type !== 'failure') draft?.saved();
					if (result.type === 'failure') {
						const { message = this.#t.common.failed, field = null, errors } = result.data ?? {};
						this.problem = { message, field, errors };
						await tick();
						formElement.querySelector<HTMLElement>('[aria-invalid=true], fieldset[data-invalid]')?.focus();
						return;
					}
					// What the app does next is its own doing, even if it leads where a link was pressed meanwhile.
					askedFor(null);
					await done(result);
				} finally {
					this.busy = false;
				}
			};
		};
	}
}
