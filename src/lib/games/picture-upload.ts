// Läuft im Browser: ein eigenes Bild an die Route des Spiels senden oder entfernen. Das Bild ist der Body
// der Anfrage, kein Formular; das Formular des Spiels bleibt so unter 512 KB.
import { IMAGE_MESSAGES, MAX_IMAGE_BYTES } from '#lib/games/picture.js';

export type PictureResult = { ok: true } | { ok: false; message: string; expired?: true };

type Send = (url: string, init: RequestInit) => Promise<Response>;

/** Ein Problem, das schon vor dem Senden feststeht: leer oder zu groß. Das Format prüft der Server am Inhalt. */
export function chosenProblem(file: Pick<File, 'size'>): string | null {
	if (file.size === 0) return IMAGE_MESSAGES.empty;
	return file.size > MAX_IMAGE_BYTES ? IMAGE_MESSAGES.tooBig : null;
}

/** Die Meldung der App aus einer Antwort, wenn sie eine mitschickt. */
async function messageOf(response: Response): Promise<string | null> {
	try {
		const body: unknown = await response.json();
		const message = typeof body === 'object' && body !== null ? (body as { message?: unknown }).message : undefined;
		return typeof message === 'string' && message !== '' ? message : null;
	} catch {
		return null;
	}
}

async function result(response: Response, otherwise: string): Promise<PictureResult> {
	if (response.ok) return { ok: true };
	if (response.status === 401) {
		return {
			ok: false,
			expired: true,
			message: 'Deine Anmeldung war abgelaufen. Wähle das Bild noch einmal.'
		};
	}
	// 503 meldet die App selbst, wenn gerade zu viele Bilder warten.
	const known = (response.status >= 400 && response.status < 500) || response.status === 503;
	const message = known ? await messageOf(response) : null;
	// Ein Proxy, der den Body ablehnt, schickt keine Meldung der App.
	if (message === null && response.status === 413) return { ok: false, message: IMAGE_MESSAGES.tooBig };
	return { ok: false, message: message ?? otherwise };
}

const url = (gameId: number) => `/spiele/${gameId}/bild`;

/**
 * Ersetzt das Bild des Spiels. `application/octet-stream` ist Absicht: SvelteKit hält Anfragen ohne Typ
 * oder mit einem Formulartyp für Formulare fremder Seiten und prüft sie auf ihre Herkunft; ein anderer
 * Typ kann eine fremde Seite nicht ohne Rückfrage senden.
 */
export async function uploadPicture(gameId: number, file: Blob, send: Send = fetch): Promise<PictureResult> {
	try {
		const response = await send(url(gameId), {
			method: 'POST',
			headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
			body: file
		});
		return await result(response, 'Das Bild konnte nicht gespeichert werden. Versuch es gleich noch einmal.');
	} catch {
		return {
			ok: false,
			message: 'Das Bild konnte nicht gesendet werden. Prüfe die Verbindung und versuch es noch einmal.'
		};
	}
}

/** Entfernt das Bild des Spiels. */
export async function deletePicture(gameId: number, send: Send = fetch): Promise<PictureResult> {
	try {
		// Auch ohne Body mit diesem Typ, damit sich die Anfrage nicht auf die Herkunftsangabe des Browsers verlässt.
		const headers = { 'content-type': 'application/octet-stream', accept: 'application/json' };
		const response = await send(url(gameId), { method: 'DELETE', headers });
		return await result(response, 'Das Bild konnte nicht entfernt werden. Versuch es gleich noch einmal.');
	} catch {
		return {
			ok: false,
			message: 'Das Bild konnte nicht entfernt werden. Prüfe die Verbindung und versuch es noch einmal.'
		};
	}
}

/**
 * Setzt um, was im Formular zum Bild gewählt wurde: ein neues Bild senden, sonst das Bild entfernen,
 * sonst nichts. Ein gewähltes Bild geht vor „entfernen“, denn es ersetzt das alte ohnehin.
 */
export async function applyPicture(
	gameId: number,
	wish: { file: File | null; remove: boolean },
	send?: Send
): Promise<PictureResult> {
	if (wish.file) {
		const problem = chosenProblem(wish.file);
		return problem ? { ok: false, message: problem } : uploadPicture(gameId, wish.file, send);
	}
	return wish.remove ? deletePicture(gameId, send) : { ok: true };
}

/** Die Nummer des Spiels aus dem Ziel, zu dem das Anlegen weiterleitet (`/spiele/<Nummer>`), sonst `null`. */
export function gameIdFromLocation(location: string): number | null {
	const match = /^\/spiele\/(\d+)(?:[?#]|$)/.exec(location);
	return match ? Number(match[1]) : null;
}
