// Runs in the browser: forms that are submitted in the background. Messages, expired sign-in
// and drafts, shared by all forms.
import { onMount } from 'svelte';
import type { ActionResult } from '$app/forms';
import { page } from '$app/state';
import { dropDraft, readDraft, tabStorage, writeDraft } from '#lib/games/drafts.js';
import { leaveFor } from '#lib/games/leaving.js';
import { isOutdated, serverAnsweredIn } from '#lib/games/page-language.js';
import type { Language, Texts } from '#lib/texts/index.js';

/**
 * Why sending failed: the app's message if the server gave a known answer (404 for example), otherwise
 * `otherwise`, for example without a connection or on an unexpected error.
 */
function problemText(result: Extract<ActionResult, { type: 'error' }>, otherwise: string): string {
	const known = result.status !== undefined && result.status >= 400 && result.status < 500;
	return known ? result.error.message : otherwise;
}

export interface Draft {
	/** Stores the current inputs; `false` if the browser does not allow it. */
	save(): boolean;
	/** After a response from the app: the draft is outdated. */
	clear(): void;
}

/**
 * Draft for the form `form`, called while the component is set up. If there still is one at this address
 * and in this account, `restore` gets it. Leaving the form within the app, for example with “Cancel”,
 * discards it; on the way to the sign-in it stays, because that loads a new page.
 */
export function keepDraft<T>(form: string, values: () => T, restore: (values: T) => void): Draft {
	// The account in which the form was opened, even if another one is signed in by now.
	let account = 0;
	const place = () => ({ account, url: page.url.pathname + page.url.search });
	const clear = () => dropDraft(tabStorage(), form);
	onMount(() => {
		account = page.data.account ?? 0;
		const stored = readDraft<T>(tabStorage(), form, place());
		if (stored !== null) restore(stored);
		return clear;
	});
	return { save: () => writeDraft(tabStorage(), form, place(), values()), clear };
}

/**
 * A form was rejected, and the message is in another language than the page (see page-language.ts): loads the page anew,
 * and the inputs come back from the draft. `false` if the languages are the same, or if the form has no draft or could
 * not store it: then the message is shown as it is, because a reload would take the reason and other inputs with it.
 */
export function reloadedForLanguage(language: Language | undefined, ...drafts: (Draft | undefined)[]): boolean {
	if (language) serverAnsweredIn(language);
	if (!isOutdated() || !drafts.every((draft) => draft?.save())) return false;
	leaveFor(null);
	return true;
}

export interface Notice {
	/** Stores a notice for the page `url` (path and search), in the account of this page; `false` if the browser does not allow it. */
	leave(url: string, text: string): boolean;
}

/**
 * A notice that survives a change of page or a sign-in and appears exactly once: on the page it was left
 * for, and in the same account. `show` gets it while the component is set up. It is stored among the
 * drafts, so like them it is lost when signing out and never appears in a different account.
 */
export function keepNotice(name: string, show: (text: string) => void): Notice {
	let account = 0;
	onMount(() => {
		account = page.data.account ?? 0;
		const text = readDraft<string>(tabStorage(), name, { account, url: page.url.pathname + page.url.search });
		if (text === null) return;
		dropDraft(tabStorage(), name);
		show(text);
	});
	return { leave: (url, text) => writeDraft(tabStorage(), name, { account, url }, text) };
}

/**
 * Reacts to a request that got no answer from the domain logic and returns the message for it. If the
 * sign-in has expired, the way leads to the sign-in instead and then back to this page; in that case
 * the result is `null`.
 */
export function handleProblem(
	t: Texts,
	result: Extract<ActionResult, { type: 'error' }>,
	otherwise: string,
	draft?: Draft
): string | null {
	if (result.status !== 401) return problemText(result, otherwise);
	if (draft && !draft.save()) {
		return t.common.signedOutElsewhere;
	}
	leaveFor(`/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`);
	return null;
}
