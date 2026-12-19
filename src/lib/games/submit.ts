// Läuft im Browser: Formulare, die im Hintergrund gesendet werden. Meldungen, abgelaufene Anmeldung
// und Entwürfe, gemeinsam für alle Formulare.
import { onMount } from 'svelte';
import type { ActionResult } from '$app/forms';
import { page } from '$app/state';
import { dropDraft, readDraft, tabStorage, writeDraft } from '#lib/games/drafts.js';

export const KEPT = 'Deine Eingaben sind noch da. Speichere sie noch einmal.';

/**
 * Warum das Senden scheiterte: die Meldung der App, wenn der Server eine bekannte Antwort gab (etwa
 * 404), sonst `otherwise`, zum Beispiel ohne Verbindung oder bei einem unerwarteten Fehler.
 */
function problemText(result: Extract<ActionResult, { type: 'error' }>, otherwise: string): string {
	const known = result.status !== undefined && result.status >= 400 && result.status < 500;
	return known ? result.error.message : otherwise;
}

export interface Draft {
	/** Legt die jetzigen Eingaben ab; `false`, wenn der Browser das nicht zulässt. */
	save(): boolean;
	/** Nach einer Antwort der App: Der Entwurf ist überholt. */
	clear(): void;
}

/**
 * Entwurf zum Formular `form`, aufgerufen beim Aufbau der Komponente. Liegt auf dieser Adresse und in
 * diesem Konto noch einer, bekommt ihn `restore`. Wer das Formular innerhalb der App verlässt, etwa mit
 * „Abbrechen“, verwirft ihn; beim Weg zur Anmeldung bleibt er, denn der lädt eine neue Seite.
 */
export function keepDraft<T>(form: string, values: () => T, restore: (values: T) => void): Draft {
	// Das Konto, in dem das Formular aufging, auch wenn inzwischen ein anderes angemeldet ist.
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
 * Reagiert auf eine Anfrage, die keine Antwort der Fachlogik bekam, und liefert die Meldung dazu. Ist
 * die Anmeldung abgelaufen, geht es stattdessen zur Anmeldung und danach auf diese Seite zurück; dann
 * ist das Ergebnis `null`.
 */
export function handleProblem(
	result: Extract<ActionResult, { type: 'error' }>,
	otherwise: string,
	draft?: Draft
): string | null {
	if (result.status !== 401) return problemText(result, otherwise);
	if (draft && !draft.save()) {
		return 'Du bist nicht mehr angemeldet. Melde dich in einem neuen Tab an und speichere hier noch einmal.';
	}
	location.assign(`/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`);
	return null;
}
