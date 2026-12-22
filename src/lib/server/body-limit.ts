import { error } from '@sveltejs/kit';
import { MAX_IMAGE_BYTES } from '#lib/shared/picture.js';
import { englishText, problem } from '#lib/texts/problem.js';

/**
 * The body of a request may be this large, except when uploading a picture: 512 KB. The Node server has
 * only a single limit for all routes (`BODY_SIZE_LIMIT`). Because pictures of up to 10 MB need more, it is
 * set to 11 MB, and the app itself limits everything else to the old value here.
 */
export const BODY_LIMIT = 512 * 1024;

/** The error for reading a body that is too large: a 413 with its own message, by which REST recognises it. */
function tooLarge(message: string): unknown {
	try {
		error(413, message);
	} catch (thrown) {
		return thrown;
	}
}

/**
 * The request with a body whose reading fails with 413 as soon as it exceeds `limit` bytes, just as the
 * Node server does at its limit. If the sender states a larger length, reading fails at once without
 * touching the body. The source is never cancelled from here: that would cut the connection before the
 * answer (413) reaches the sender. `message` is what an error page then says.
 */
export function limitBody(
	request: Request,
	limit: number = BODY_LIMIT,
	message: string = englishText(problem('requestTooLarge'))
): Request {
	const source = request.body;
	if (source === null) return request;

	const declared = Number(request.headers.get('content-length'));
	let body: ReadableStream<Uint8Array>;
	if (Number.isFinite(declared) && declared > limit) {
		body = new ReadableStream({ start: (controller) => controller.error(tooLarge(message)) });
	} else {
		const reader = source.getReader();
		let size = 0;
		body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				const { done, value } = await reader.read();
				if (done) return controller.close();
				size += value.byteLength;
				if (size > limit) return controller.error(tooLarge(message));
				controller.enqueue(value);
			},
			cancel: (reason) => reader.cancel(reason)
		});
	}
	// `duplex` is mandatory for streams; the DOM types do not know it.
	return new Request(request, { body, duplex: 'half' } as RequestInit);
}

/** The value of `BODY_SIZE_LIMIT` in bytes, as the Node server reads it (K, M, G with 1024); `NaN` if the server does not accept it. */
function serverLimit(value: string): number {
	const multiplier = { K: 1024, M: 1024 * 1024, G: 1024 * 1024 * 1024 }[value.slice(-1).toUpperCase()];
	return Number(multiplier ? value.slice(0, -1) : value) * (multiplier ?? 1);
}

/**
 * A message for the log at start-up if the limit of the Node server is too low for a picture: without
 * `BODY_SIZE_LIMIT` 512 KB apply, and no picture above 512 KB could be uploaded. `null` if all is well.
 * If the value is not a number at all, the server does not start; it reports that itself.
 */
export function bodyLimitProblem(value: string | undefined): string | null {
	const text = value?.trim() ?? '';
	const remedy = 'Set BODY_SIZE_LIMIT=11M (as in the image), otherwise pictures fail with “too large”.';
	if (text === '') {
		return `Pictures: BODY_SIZE_LIMIT is missing. The server then accepts only requests up to 512 KB, and pictures up to 10 MB cannot be uploaded. ${remedy}`;
	}
	const limit = serverLimit(text);
	if (Number.isNaN(limit) || limit >= MAX_IMAGE_BYTES) return null;
	return `Pictures: BODY_SIZE_LIMIT is too small for pictures up to 10 MB. ${remedy}`;
}
