// Läuft im Browser: Meldungen zu Formularen, die im Hintergrund gesendet werden.
import type { ActionResult } from '$app/forms';

/**
 * Warum das Senden scheiterte: die Meldung der App, wenn der Server eine bekannte Antwort gab (etwa
 * 404), sonst `otherwise`, zum Beispiel ohne Verbindung oder bei einem unerwarteten Fehler.
 */
export function problemText(
	result: Extract<ActionResult, { type: 'error' }>,
	otherwise: string
): string {
	const known = result.status !== undefined && result.status >= 400 && result.status < 500;
	return known ? result.error.message : otherwise;
}
