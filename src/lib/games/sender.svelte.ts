import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '$app/forms';
import { handleProblem, type Draft } from '#lib/games/submit.js';

type Done = (result: Extract<ActionResult, { type: 'success' | 'redirect' }>) => void | Promise<void>;

/** Submits the forms of a component in the background, one after another, and remembers the problem. */
export class Sender {
	busy = $state(false);
	/** Why it did not work and, if known, at which field. */
	problem = $state.raw<{ message: string; field: string | null } | null>(null);

	/** The message for one of these fields, otherwise nothing. */
	at(...fields: string[]): string | undefined {
		return this.problem?.field && fields.includes(this.problem.field) ? this.problem.message : undefined;
	}

	/** For `use:enhance`; `done` runs after success, and until it is finished `busy` stays set. */
	send(done: Done, draft?: Draft): SubmitFunction {
		return ({ cancel }) => {
			if (this.busy) return cancel();
			this.busy = true;
			this.problem = null;
			// Already now: if the response is lost, the inputs also survive a reload.
			draft?.save();
			return async ({ result, formElement }) => {
				try {
					if (result.type === 'error') {
						const message = handleProblem(
							result,
							`That didn’t work. ${draft ? 'Your entries are still here. ' : ''}Try again in a moment.`,
							draft
						);
						this.problem = message === null ? null : { message, field: null };
						return;
					}
					draft?.clear();
					if (result.type === 'failure') {
						const { message = 'That didn’t work.', field = null } = result.data ?? {};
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
