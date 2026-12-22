// A game's own picture: read it (GET), replace it (POST, the body is the picture) and remove it
// (DELETE). Only in the account the game belongs to; anything else does not exist (404). Access is checked
// by `handle` (pages under `(app)`), which also says that this route is the only one that may accept a body
// above 512 KB and let its answer be cached for a long time.
import { error, json } from '@sveltejs/kit';
import { IMAGE_SIZES, MAX_IMAGE_BYTES, type ImageSize } from '#lib/shared/picture.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { ImageBusyError, isBusy, PICTURES_BUSY, readImage, removeImage, requireGame, saveImage } from '#lib/server/images.js';
import { say } from '#lib/server/language.js';
import { gameId, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import { problem as about } from '#lib/texts/problem.js';
import type { RequestHandler } from './$types';

const isSize = (value: string): value is ImageSize => (IMAGE_SIZES as readonly string[]).includes(value);

/** A picture that does not exist or belongs to another account is a missing page. */
async function orMissing<T>(locals: App.Locals, work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (problem) {
		if (problem instanceof DomainError && problem.code === 'not_found') error(404, say(locals, problem));
		throw problem;
	}
}

export const GET: RequestHandler = async ({ locals, params, url }) => {
	const { db, owner } = session(locals);
	const id = gameId(locals, params.id);
	const size = url.searchParams.get('size') ?? 'large';
	// The identifier is part of the address: only that way may the answer be cached for a long time, because
	// a different picture has a different address.
	const version = url.searchParams.get('v');
	if (!isSize(size) || !version) error(404, say(locals, about('pictureMissing')));
	const bytes = await orMissing(locals, readImage(db, getRuntime().config, owner, id, size, version));
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': 'image/webp',
			'content-length': String(bytes.length),
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=31536000, immutable'
		}
	});
};

/** The answer to an error while saving: message (and field) as JSON. */
function failure(locals: App.Locals, problem: unknown): Response {
	if (problem instanceof ImageBusyError) return busy(locals);
	if (problem instanceof DomainError) {
		const status =
			problem.code === 'not_found' ? 404 : problem.code === 'conflict' ? 409 : problem.problem?.code === 'pictureTooBig' ? 413 : 400;
		const message = say(locals, problem);
		return json(problem.field ? { message, field: problem.field } : { message }, { status });
	}
	throw problem;
}

/** Too many pictures are already waiting: try again later. */
const busy = (locals: App.Locals) =>
	json({ message: say(locals, PICTURES_BUSY) }, { status: 503, headers: { 'retry-after': '30' } });

const tooBig = () => new DomainError('invalid', about('pictureTooBig'), 'image');
const isTooLarge = (thrown: unknown): boolean =>
	typeof thrown === 'object' && thrown !== null && 'status' in thrown && thrown.status === 413;

/**
 * Reads the body, but never more than needed to know that it is too large. Reading is not cancelled in
 * that case: that would cut the connection before the answer arrives.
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
		// The server itself makes reading fail with 413 if its own limit has already been exceeded.
		if (isTooLarge(thrown)) throw tooBig();
		throw thrown;
	}
	return Buffer.concat(chunks);
}

/**
 * Replaces the picture. The body is the picture itself, not a form; the declared type does not count, the
 * format is recognised by the content. Without a suitable type (the app sends `application/octet-stream`)
 * SvelteKit would take the request for a form and not turn away other sites.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const { db, owner } = session(locals);
	const id = gameId(locals, params.id);
	const { config } = getRuntime();
	try {
		// The game first: if it is not yours, the body is not read. Nor is it when the queue of conversions is
		// full: until a slot is free, it would only take up memory.
		requireGame(db, owner, id);
		if (isBusy()) return busy(locals);
		const imageId = await saveImage(db, config, owner, id, await readBody(request));
		return json({ imageId });
	} catch (problem) {
		return failure(locals, problem);
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	const { db, owner } = session(locals);
	const id = gameId(locals, params.id);
	try {
		await removeImage(db, getRuntime().config, owner, id);
		return new Response(null, { status: 204 });
	} catch (problem) {
		return failure(locals, problem);
	}
};
