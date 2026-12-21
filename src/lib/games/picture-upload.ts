// Runs in the browser: send a game's own picture to its route or remove it. The picture is the body of
// the request, not a form; that way the form of the game stays below 512 KB.
import { IMAGE_MESSAGES, MAX_IMAGE_BYTES } from '#lib/shared/picture.js';

export type PictureResult = { ok: true } | { ok: false; message: string; expired?: true };

type Send = (url: string, init: RequestInit) => Promise<Response>;

/** A problem that is clear before sending: empty or too large. The server checks the format by the content. */
export function chosenProblem(file: Pick<File, 'size'>): string | null {
	if (file.size === 0) return IMAGE_MESSAGES.empty;
	return file.size > MAX_IMAGE_BYTES ? IMAGE_MESSAGES.tooBig : null;
}

/** The app's message from a response, if it sends one along. */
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
			message: 'Your sign-in had expired. Choose the picture again.'
		};
	}
	// The app itself reports 503 when too many pictures are waiting.
	const known = (response.status >= 400 && response.status < 500) || response.status === 503;
	const message = known ? await messageOf(response) : null;
	// A proxy that rejects the body does not send a message from the app.
	if (message === null && response.status === 413) return { ok: false, message: IMAGE_MESSAGES.tooBig };
	return { ok: false, message: message ?? otherwise };
}

const url = (gameId: number) => `/games/${gameId}/image`;

/**
 * Replaces the picture of the game. `application/octet-stream` is deliberate: SvelteKit takes requests
 * without a type or with a form type for forms of foreign pages and checks their origin; a foreign page
 * cannot send any other type without a preflight request.
 */
export async function uploadPicture(gameId: number, file: Blob, send: Send = fetch): Promise<PictureResult> {
	try {
		const response = await send(url(gameId), {
			method: 'POST',
			headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
			body: file
		});
		return await result(response, 'The picture couldn’t be saved. Try again in a moment.');
	} catch {
		return {
			ok: false,
			message: 'The picture couldn’t be sent. Check your connection and try again.'
		};
	}
}

/** Removes the picture of the game. */
export async function deletePicture(gameId: number, send: Send = fetch): Promise<PictureResult> {
	try {
		// With this type even without a body, so that the request does not rely on the browser's origin header.
		const headers = { 'content-type': 'application/octet-stream', accept: 'application/json' };
		const response = await send(url(gameId), { method: 'DELETE', headers });
		return await result(response, 'The picture couldn’t be removed. Try again in a moment.');
	} catch {
		return {
			ok: false,
			message: 'The picture couldn’t be removed. Check your connection and try again.'
		};
	}
}

/**
 * Carries out what was chosen for the picture in the form: send a new picture, otherwise remove the
 * picture, otherwise nothing. A chosen picture takes precedence over “remove”, as it replaces the old one anyway.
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

/** The number of the game from the target adding redirects to (`/games/<number>`), otherwise `null`. */
export function gameIdFromLocation(location: string): number | null {
	const match = /^\/games\/(\d+)(?:[?#]|$)/.exec(location);
	return match ? Number(match[1]) : null;
}
