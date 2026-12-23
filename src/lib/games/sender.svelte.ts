import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '$app/forms';
import { onCorrection } from '#lib/games/corrections.js';
import { arrived, handleProblem, reloadedForLanguage, reportUnsaved, type Draft } from '#lib/games/submit.js';
import type { Texts } from '#lib/texts/index.js';

type Done = (result: Extract<ActionResult, { type: 'success' | 'redirect' }>) => void | Promise<void>;

/** Submits the forms of a component in the background, one after another, and remembers the problem. */
export class Sender {
	busy = $state(false);
	/** Why it did not work and, if known, at which field. */
	problem = $state.raw<{ message: string; field: string | null } | null>(null);

	readonly #t: Texts;
	constructor(t: Texts) {
		this.#t = t;
	}

	/** For `{@attach …}` at the form: the message at a field goes as soon as the field is changed. */
	readonly corrections = onCorrection(() => {
		if (this.problem?.field) this.problem = null;
	});

	/** The message for one of these fields, otherwise nothing. */
	at(...fields: string[]): string | undefined {
		return this.problem?.field && fields.includes(this.problem.field) ? this.problem.message : undefined;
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
						const { message = this.#t.common.failed, field = null } = result.data ?? {};
						this.problem = { message, field };
						await tick();
						formElement.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
						return;
					}
					await done(result);
				} finally {
					this.busy = false;
				}
			};
		};
	}
}
