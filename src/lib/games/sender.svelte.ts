import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '$app/forms';
import { handleProblem, type Draft } from '#lib/games/submit.js';

type Done = (result: Extract<ActionResult, { type: 'success' | 'redirect' }>) => void | Promise<void>;

/** Sendet die Formulare einer Komponente im Hintergrund, eines nach dem anderen, und merkt sich das Problem. */
export class Sender {
	busy = $state(false);
	/** Warum es nicht ging und, falls bekannt, an welchem Feld. */
	problem = $state.raw<{ message: string; field: string | null } | null>(null);

	/** Die Meldung zu einem dieser Felder, sonst nichts. */
	at(...fields: string[]): string | undefined {
		return this.problem?.field && fields.includes(this.problem.field) ? this.problem.message : undefined;
	}

	/** Für `use:enhance`; `done` läuft nach Erfolg und solange bleibt `busy` gesetzt. */
	send(done: Done, draft?: Draft): SubmitFunction {
		return ({ cancel }) => {
			if (this.busy) return cancel();
			this.busy = true;
			this.problem = null;
			// Schon jetzt: Geht die Antwort verloren, überstehen die Eingaben auch ein Neuladen.
			draft?.save();
			return async ({ result, formElement }) => {
				try {
					if (result.type === 'error') {
						const message = handleProblem(
							result,
							`Das hat nicht geklappt. ${draft ? 'Deine Eingaben sind noch da, versuch' : 'Versuch'} es gleich noch einmal.`,
							draft
						);
						this.problem = message === null ? null : { message, field: null };
						return;
					}
					draft?.clear();
					if (result.type === 'failure') {
						const { message = 'Das hat nicht geklappt.', field = null } = result.data ?? {};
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
