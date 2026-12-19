// Das eigene Bild eines Spiels: lesen (GET), ersetzen (POST, der Body ist das Bild) und entfernen
// (DELETE). Nur im Konto, dem das Spiel gehört; alles andere gibt es nicht (404). Der Zugang prüft
// `handle` (Seiten unter `(app)`); dort steht auch, dass diese Route als einzige einen Body über 512 KB
// annehmen und ihre Antwort lange zwischenspeichern lassen darf.
import { error, json } from '@sveltejs/kit';
import { IMAGE_MESSAGES, IMAGE_SIZES, MAX_IMAGE_BYTES, type ImageSize } from '#lib/games/picture.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { ImageBusyError, isBusy, readImage, removeImage, requireGame, saveImage } from '#lib/server/images.js';
import { gameId, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

const isSize = (value: string): value is ImageSize => (IMAGE_SIZES as readonly string[]).includes(value);

/** Ein Bild, das es nicht gibt oder das einem anderen Konto gehört, ist eine fehlende Seite. */
async function orMissing<T>(work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (problem) {
		if (problem instanceof DomainError && problem.code === 'not_found') error(404, problem.message);
		throw problem;
	}
}

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	const size = url.searchParams.get('groesse') ?? 'gross';
	// Die Kennung gehört zur Adresse: Nur so darf die Antwort lange zwischengespeichert werden, denn
	// ein anderes Bild hat eine andere Adresse.
	const version = url.searchParams.get('v');
	if (!isSize(size) || !version) error(404, IMAGE_MESSAGES.missing);
	const bytes = await orMissing(readImage(db, getRuntime().config, accountId, id, size, version));
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': 'image/webp',
			'content-length': String(bytes.length),
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=31536000, immutable'
		}
	});
};

/** Die Antwort auf einen Fehler beim Speichern: Meldung (und Feld) als JSON. */
function failure(problem: unknown): Response {
	if (problem instanceof ImageBusyError) return busy();
	if (problem instanceof DomainError) {
		const status =
			problem.code === 'not_found' ? 404 : problem.code === 'conflict' ? 409 : problem.message === IMAGE_MESSAGES.tooBig ? 413 : 400;
		return json(problem.field ? { message: problem.message, field: problem.field } : { message: problem.message }, { status });
	}
	throw problem;
}

/** Es warten schon zu viele Bilder: später noch einmal. */
const busy = () =>
	json({ message: IMAGE_MESSAGES.busy }, { status: 503, headers: { 'retry-after': '30' } });

const tooBig = () => new DomainError('invalid', IMAGE_MESSAGES.tooBig, 'image');
const isTooLarge = (thrown: unknown): boolean =>
	typeof thrown === 'object' && thrown !== null && 'status' in thrown && thrown.status === 413;

/**
 * Liest den Body, aber nie mehr als nötig, um zu wissen, dass er zu groß ist. Abgebrochen wird dabei
 * nicht: Das würde die Verbindung trennen, bevor die Antwort ankommt.
 */
async function readBody(request: Request): Promise<Uint8Array> {
	const declared = Number(request.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) throw tooBig();
	if (request.body === null) return new Uint8Array();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		const reader = request.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_IMAGE_BYTES) throw tooBig();
			chunks.push(value);
		}
	} catch (thrown) {
		// Der Server selbst lässt das Lesen mit 413 scheitern, wenn schon sein Limit überschritten ist.
		if (isTooLarge(thrown)) throw tooBig();
		throw thrown;
	}
	return Buffer.concat(chunks);
}

/**
 * Ersetzt das Bild. Der Body ist das Bild selbst, kein Formular; der angegebene Typ zählt nicht, das
 * Format wird am Inhalt erkannt. Ohne passenden Typ (`application/octet-stream` schickt die App) würde
 * SvelteKit die Anfrage für ein Formular halten und fremde Seiten nicht abweisen.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	const { config } = getRuntime();
	try {
		// Zuerst das Spiel: Wem es nicht gehört, dessen Body wird nicht gelesen. Ebenso nicht, wenn die
		// Schlange der Umwandlungen voll ist: Bis ein Platz frei ist, hielte es nur Speicher fest.
		requireGame(db, accountId, id);
		if (isBusy()) return busy();
		const imageId = await saveImage(db, config, accountId, id, await readBody(request));
		return json({ imageId });
	} catch (problem) {
		return failure(problem);
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	try {
		await removeImage(db, getRuntime().config, accountId, id);
		return new Response(null, { status: 204 });
	} catch (problem) {
		return failure(problem);
	}
};
