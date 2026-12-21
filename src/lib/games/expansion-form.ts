// Translates between the form for expansions and `ExpansionInput`. Also runs in the browser.
import { wholeNumber } from '#lib/games/form.js';
import type { Expansion, ExpansionInput } from '#lib/shared/types.js';

/** What is in the form. */
export type ExpansionFormValues = Record<keyof ExpansionInput, string>;

export function expansionValues(expansion?: Expansion): ExpansionFormValues {
	const text = (value: string | number | null | undefined) => String(value ?? '');
	return {
		name: text(expansion?.name),
		year: text(expansion?.year),
		rulesUrl: text(expansion?.rulesUrl),
		minPlayers: text(expansion?.minPlayers),
		maxPlayers: text(expansion?.maxPlayers),
		minMinutes: text(expansion?.minMinutes),
		maxMinutes: text(expansion?.maxMinutes)
	};
}

/** The inputs for the domain, which checks them. */
export function expansionFromForm(data: FormData): Required<ExpansionInput> {
	const text = (name: keyof ExpansionInput) => String(data.get(name) ?? '').trim();
	return {
		name: text('name'),
		year: wholeNumber(text('year')),
		rulesUrl: text('rulesUrl') || null,
		minPlayers: wholeNumber(text('minPlayers')),
		maxPlayers: wholeNumber(text('maxPlayers')),
		minMinutes: wholeNumber(text('minMinutes')),
		maxMinutes: wholeNumber(text('maxMinutes'))
	};
}
