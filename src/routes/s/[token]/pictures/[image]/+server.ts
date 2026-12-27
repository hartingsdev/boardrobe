import { openShelf } from '#lib/server/auth/confirm.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { readSharedImage } from '#lib/server/images.js';
import { say } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import { problem } from '#lib/texts/problem.js';
import type { RequestHandler } from './$types';

/** One answer for every reason: a link that does not work, a picture that does not exist or belongs to somebody else. */
const missing = (locals: App.Locals) => new Response(say(locals, problem('pictureMissing')), { status: 404 });

/**
 * A picture of a shared shelf. The link is checked anew each time, and `handle` lets nobody keep the answer: unlike the
 * pictures for the owner, these have to be gone once the link is.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const { db, config } = getRuntime();
	const shelf = await openShelf(db, config, params.token, new Date());
	if (!shelf) return missing(locals);
	try {
		const picture = await readSharedImage(db, config, shelf.reader, params.image);
		return new Response(picture as BodyInit, {
			headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' }
		});
	} catch (failure) {
		if (failure instanceof DomainError && failure.code === 'not_found') return missing(locals);
		throw failure;
	}
};
