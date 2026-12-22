// Answers a form here in the browser as the server would for the required fields.
export function enhance(form, submit) {
	const handle = async (event) => {
		event.preventDefault();
		let cancelled = false;
		const formData = new FormData(form);
		const answer = submit?.({ formElement: form, formData, cancel: () => (cancelled = true), submitter: event.submitter, action: new URL('https://draft.invalid/'), controller: new AbortController() });
		if (cancelled || !answer) return;
		const result = window.draftAnswer(form, formData);
		await answer({ result, formElement: form, formData, action: new URL('https://draft.invalid/'), update: async () => window.draftUpdate?.(result) });
	};
	form.addEventListener('submit', handle);
	return { destroy: () => form.removeEventListener('submit', handle) };
}
