import { error } from '@sveltejs/kit';
import { MAX_IMAGE_BYTES } from '#lib/games/picture.js';

/**
 * So groß darf der Body einer Anfrage sein, außer beim Hochladen eines Bildes: 512 KB. Der Node-Server
 * hat nur ein einziges Limit für alle Routen (`BODY_SIZE_LIMIT`). Weil Bilder bis 10 MB mehr brauchen,
 * steht es auf 11 MB, und alles andere begrenzt die App hier selbst auf den alten Wert.
 */
export const BODY_LIMIT = 512 * 1024;

/** Der Fehler beim Lesen eines zu großen Bodys: ein 413 mit eigener Meldung, an dem REST ihn erkennt. */
function tooLarge(): unknown {
	try {
		error(413, 'Die Anfrage ist zu groß.');
	} catch (thrown) {
		return thrown;
	}
}

/**
 * Die Anfrage mit einem Body, dessen Lesen mit 413 scheitert, sobald er `limit` Bytes übersteigt, so
 * wie es der Node-Server bei seinem Limit tut. Gibt der Absender eine größere Länge an, scheitert das
 * Lesen sofort, ohne den Body anzufassen. Die Quelle wird nie von hier aus abgebrochen: Das würde die
 * Verbindung trennen, bevor die Antwort (413) beim Absender ankommt.
 */
export function limitBody(request: Request, limit: number = BODY_LIMIT): Request {
	const source = request.body;
	if (source === null) return request;

	const declared = Number(request.headers.get('content-length'));
	let body: ReadableStream<Uint8Array>;
	if (Number.isFinite(declared) && declared > limit) {
		body = new ReadableStream({ start: (controller) => controller.error(tooLarge()) });
	} else {
		const reader = source.getReader();
		let size = 0;
		body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				const { done, value } = await reader.read();
				if (done) return controller.close();
				size += value.byteLength;
				if (size > limit) return controller.error(tooLarge());
				controller.enqueue(value);
			},
			cancel: (reason) => reader.cancel(reason)
		});
	}
	// `duplex` ist bei Streams Pflicht; die DOM-Typen kennen es nicht.
	return new Request(request, { body, duplex: 'half' } as RequestInit);
}

/** Der Wert von `BODY_SIZE_LIMIT` in Bytes, wie ihn der Node-Server liest (K, M, G mit 1024); `NaN`, wenn er ihn nicht annimmt. */
function serverLimit(value: string): number {
	const multiplier = { K: 1024, M: 1024 * 1024, G: 1024 * 1024 * 1024 }[value.slice(-1).toUpperCase()];
	return Number(multiplier ? value.slice(0, -1) : value) * (multiplier ?? 1);
}

/**
 * Eine Meldung für das Protokoll beim Start, wenn das Limit des Node-Servers für ein Bild nicht reicht: Ohne
 * `BODY_SIZE_LIMIT` gilt 512 KB, und kein Bild über 512 KB ließe sich hochladen. `null`, wenn alles stimmt.
 * Ist der Wert gar keine Zahl, startet der Server nicht; das meldet er selbst.
 */
export function bodyLimitProblem(value: string | undefined): string | null {
	const text = value?.trim() ?? '';
	const remedy = 'Setze BODY_SIZE_LIMIT=11M (so steht es im Image), sonst scheitern Bilder mit „zu groß“.';
	if (text === '') {
		return `Bilder: BODY_SIZE_LIMIT fehlt. Der Server nimmt dann nur Anfragen bis 512 KB an, Bilder bis 10 MB lassen sich nicht hochladen. ${remedy}`;
	}
	const limit = serverLimit(text);
	if (Number.isNaN(limit) || limit >= MAX_IMAGE_BYTES) return null;
	return `Bilder: BODY_SIZE_LIMIT ist zu klein für Bilder bis 10 MB. ${remedy}`;
}
