/**
 * For `{@attach …}` at a form: calls `corrected` as soon as somebody changes the field a message stands at. What is
 * wrong with the new value, only the next attempt can say. `corrected` gets the fields of that place. `Field` and the groups of buttons mark that place with
 * `data-invalid`.
 */
export function onCorrection(corrected: (fields: string[]) => void) {
	return (form: HTMLFormElement) => {
		const changed = ({ type, target }: Event) => {
			if (!(target instanceof Element)) return;
			const place = target.closest('[data-invalid]');
			if (!place) return;
			// Chips, suggestions and buttons with two states are no fields: pressing them is the change.
			if (type === 'click' && !target.closest('button, [role=option]')) return;
			// A place names its fields, or they are the names of what it holds.
			const named = place.getAttribute('data-invalid');
			corrected(
				named ? named.split(' ') : [...place.querySelectorAll('[name]')].map((field) => field.getAttribute('name')!)
			);
		};
		form.addEventListener('input', changed);
		form.addEventListener('click', changed);
		return () => {
			form.removeEventListener('input', changed);
			form.removeEventListener('click', changed);
		};
	};
}

/** Why an attempt was rejected: the first message with its field, and one for every field with a mistake. */
export interface Rejection {
	message: string;
	field: string | null;
	errors?: Record<string, string>;
}

/** The message of every field with a mistake. */
export const fieldErrors = ({ message, field, errors }: Rejection): Record<string, string> =>
	errors && Object.keys(errors).length > 0 ? errors : field ? { [field]: message } : {};

/** The rejection without what has been corrected, or `null` if nothing is left. */
export function without(rejection: Rejection, fields: readonly string[]): Rejection | null {
	const errors = fieldErrors(rejection);
	const left = Object.entries(errors).filter(([field]) => !fields.includes(field));
	if (left.length === Object.keys(errors).length) return rejection;
	if (left.length === 0) return null;
	const [[field, message]] = left;
	return { message, field, errors: Object.fromEntries(left) };
}
