// Runs in the browser: forms that are submitted in the background. Messages, expired sign-in
// and drafts, shared by all forms.
import { stayedPut } from '#lib/games/offline.js';
import { onMount } from 'svelte';
import type { ActionResult } from '$app/forms';
import { navigating, page } from '$app/state';
import { wantAnew } from '#lib/games/anew.js';
import { dropDraft, readDraft, readKept, tabStorage, writeDraft, writeKept, type Kept } from '#lib/games/drafts.js';
import { leaveFor } from '#lib/games/leaving.js';
import { isOutdated, serverAnsweredIn } from '#lib/games/page-language.js';
import type { Language, Texts } from '#lib/texts/index.js';
import { showProblem, withdrawLink, withdrawMessage } from '#lib/ui/Toast.svelte';

/**
 * Why sending failed: the app's message if the server gave a known answer (404 for example), otherwise
 * `otherwise`, for example without a connection or on an unexpected error.
 */
function problemText(result: Extract<ActionResult, { type: 'error' }>, otherwise: string): string {
	const known = result.status !== undefined && result.status >= 400 && result.status < 500;
	return known ? result.error.message : otherwise;
}

export interface Draft {
	/** Stores the current inputs; `false` if the browser does not allow it. Belongs right before sending. */
	save(): boolean;
	/** After a response from the app: the draft is outdated. */
	clear(): void;
	/**
	 * What was sent last is saved. Older entries that could not be saved from there are outdated: after a change all of
	 * them, after an addition those with the same content, which would add it a second time.
	 */
	saved(): void;
	/**
	 * What was saved last with `save` is being sent now; to be called once the answer is there. Until then older entries
	 * from the same address are not kept: opened and saved, they could undo what is on its way.
	 */
	sending(): () => void;
	/** The form is no longer there; an answer that comes now must not touch the page. */
	readonly left: boolean;
	/**
	 * After leaving, if what was sent last could not be saved: the form gets it when it is opened again. The result leads
	 * there, or is `null` if the entries are outdated or the browser does not allow it.
	 */
	bringBack(): Back | null;
}

export interface Back {
	/** Address of the form. */
	href: string;
	/** For an addition: tells it apart from others that are kept for the same address. */
	kept?: number;
}

/** Kept apart by address, so that another form of the same kind does not overwrite it in the meantime. */
const leftDraft = (form: string, url: string) => `${form}:${url}`;

/**
 * Numbers what is sent, so that an older answer that comes late does not undo something newer. Starting with the time,
 * a number is also higher than those of entries kept from before the page was loaded.
 */
let sends = Date.now();
/** By `leftDraft`: the number of the newest that was saved, and of the one whose entries are kept. */
const newestSaved = new Map<string, number>();
const newestKept = new Map<string, number>();
/** By `leftDraft`: the numbers of what is being sent. */
const underWay = new Map<string, Set<number>>();
/** By `leftDraft`: the additions that were saved. */
const added = new Map<string, Kept<unknown>[]>();

const trimmed = (values: unknown) =>
	JSON.stringify(values, (_, value: unknown) => (typeof value === 'string' ? value.trim() : value));

/**
 * Draft for the form `form`, called while the component is set up. If there still is one at this address
 * and in this account, `restore` gets it. Leaving the form within the app, for example with “Cancel”,
 * discards it; on the way to the sign-in it stays, because that loads a new page. If the form is left while its inputs are
 * being sent and they are not saved, `reportUnsaved` brings them back.
 *
 * `edits`: the form changes something that exists, so that newer inputs from the same address replace older ones. Entries
 * of an older change are also dropped as soon as a newer one is sent, and not brought back while it is under way.
 *
 * A form that adds something keeps every addition that could not be saved, and gets one of them each time it is opened,
 * the last one first. The next one added is another one, unless it is the `same`: once that is saved, keeping it would
 * only add it twice.
 */
export function keepDraft<T>(
	form: string,
	values: () => T,
	restore: (values: T) => void,
	{ edits = false, same = (one: T, other: T) => trimmed(one) === trimmed(other) } = {}
): Draft {
	// The account in which the form was opened, even if another one is signed in by now.
	let account = 0;
	const place = () => ({ account, url: page.url.pathname + page.url.search });
	let left = false;
	let sent: { at: ReturnType<typeof place>; values: T; number: number } | null = null;
	const clear = () => {
		// By now the draft may belong to another form of this kind.
		if (!left) dropDraft(tabStorage(), form);
	};
	onMount(() => {
		account = page.data.account ?? 0;
		let stored = readDraft<T>(tabStorage(), form, place());
		if (stored === null) {
			const kept = leftDraft(form, place().url);
			if (edits) {
				stored = readDraft<T>(tabStorage(), kept, place());
				// From now on it is the draft of this form.
				if (stored !== null && writeDraft(tabStorage(), form, place(), stored)) dropDraft(tabStorage(), kept);
			} else {
				const all = readKept<T>(tabStorage(), kept, place());
				const last = all.pop();
				if (last) {
					stored = last.values;
					if (writeDraft(tabStorage(), form, place(), stored)) {
						writeKept(tabStorage(), kept, place(), all);
						withdrawMessage(last.number);
					}
				}
			}
		}
		if (stored !== null) restore(stored);
		return () => {
			clear();
			left = true;
		};
	});
	return {
		save: () => {
			sent = { at: place(), values: values(), number: ++sends };
			return writeDraft(tabStorage(), form, sent.at, sent.values);
		},
		clear,
		saved: () => {
			if (!sent) return;
			const kept = leftDraft(form, sent.at.url);
			if (!edits) {
				const { at, number, values } = sent;
				added.set(kept, [...(added.get(kept) ?? []), { number, values }]);
				const all = readKept<T>(tabStorage(), kept, at);
				const twice = all.filter((other) => other.number < number && same(other.values, values));
				if (!twice.length) return;
				writeKept(tabStorage(), kept, at, all.filter((other) => !twice.includes(other)));
				for (const other of twice) withdrawMessage(other.number);
				return;
			}
			newestSaved.set(kept, Math.max(sent.number, newestSaved.get(kept) ?? 0));
			// Without a number they are from before the page was loaded, so older.
			if ((newestKept.get(kept) ?? 0) < sent.number) dropDraft(tabStorage(), kept);
		},
		sending: () => {
			if (!edits || !sent) return () => {};
			const kept = leftDraft(form, sent.at.url);
			const { number } = sent;
			const numbers = underWay.get(kept) ?? new Set();
			underWay.set(kept, numbers.add(number));
			// Kept from an older one that failed before this one was sent: the same holds for them.
			const older = newestKept.get(kept);
			if (older !== undefined && older < number) {
				newestKept.delete(kept);
				dropDraft(tabStorage(), kept);
				withdrawLink(sent.at.url);
			}
			return () => void numbers.delete(number);
		},
		get left() {
			return left;
		},
		bringBack: () => {
			if (!sent) return null;
			const kept = leftDraft(form, sent.at.url);
			if (edits) {
				// Something newer is saved by now: these entries must not come back over it.
				if ((newestSaved.get(kept) ?? 0) > sent.number) return null;
				// The same for something newer that is still on its way.
				const { number } = sent;
				if ([...(underWay.get(kept) ?? [])].some((other) => other > number)) return null;
				if ((newestKept.get(kept) ?? 0) > sent.number) return { href: sent.at.url };
				if (!writeDraft(tabStorage(), kept, sent.at, sent.values)) return null;
				newestKept.set(kept, sent.number);
				return { href: sent.at.url };
			}
			const { at, number, values } = sent;
			// The same has been added since this was sent.
			if (added.get(kept)?.some((other) => other.number > number && same(other.values as T, values))) return null;
			const all = [...readKept<T>(tabStorage(), kept, at), { number, values }];
			return writeKept(tabStorage(), kept, at, all) ? { href: at.url, kept: number } : null;
		}
	};
}

/**
 * To be awaited as soon as an answer is there: somebody may be on the way to another page that is still loading. Only
 * once they have arrived is it certain whether the form was left (`Draft.left`), and nothing calls them back.
 */
export async function arrived(): Promise<void> {
	let last: Promise<void> | null = null;
	while (navigating.complete && navigating.complete !== last) {
		last = navigating.complete;
		// Fails if another navigation takes over, and never ends if it was stopped for want of a connection.
		await Promise.race([last.catch(() => {}), stayedPut()]);
	}
}

/**
 * Somebody left a form while its inputs were being sent, and they were not saved. A message says so wherever they are now,
 * and leads back to the form with the inputs.
 */
export function reportUnsaved(
	t: Texts,
	result: Extract<ActionResult, { type: 'error' | 'failure' }>,
	draft: Draft
): void {
	// The page they are on now stays, even if the server has changed to another language.
	if (result.type === 'failure' && result.data?.language) serverAnsweredIn(result.data.language);
	const reason = result.type === 'error' ? problemText(result, '') : (result.data?.message ?? '');
	const back = draft.bringBack();
	showUnsaved(t, t.common.unsavedAfterLeaving(reason), back?.href ?? null, back?.kept);
}

/** `text` with a link to the form at `url`; `kept` as in `Back`. */
export function showUnsaved(t: Texts, text: string, url: string | null, kept?: number): void {
	const link = url === null ? undefined : { href: url, label: t.common.openFormAgain, onfollow: () => wantAnew(url), id: kept };
	showProblem(text, link);
}

/**
 * A form was rejected, and the message is in another language than the page (see page-language.ts): loads the page anew,
 * and the inputs come back from the draft. `false` if the languages are the same, or if the form has no draft or could
 * not store it: then the message is shown as it is, because a reload would take the reason and other inputs with it.
 */
export function reloadedForLanguage(language: Language | undefined, draft: Draft | undefined): boolean {
	if (language) serverAnsweredIn(language);
	if (!isOutdated() || !draft?.save()) return false;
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
