/**
 * For `{@attach …}` at a form: calls `corrected` as soon as somebody changes the field a message stands at. What is
 * wrong with the new value, only the next attempt can say. `Field` and the groups of buttons mark that place with
 * `data-invalid`.
 */
export function onCorrection(corrected: () => void) {
	return (form: HTMLFormElement) => {
		const changed = ({ type, target }: Event) => {
			if (!(target instanceof Element) || !target.closest('[data-invalid]')) return;
			// Chips, suggestions and buttons with two states are no fields: pressing them is the change.
			if (type === 'click' && !target.closest('button, [role=option]')) return;
			corrected();
		};
		form.addEventListener('input', changed);
		form.addEventListener('click', changed);
		return () => {
			form.removeEventListener('input', changed);
			form.removeEventListener('click', changed);
		};
	};
}
