import { describe, expect, it, vi } from 'vitest';
import { imageUrl, MAX_IMAGE_BYTES } from '#lib/shared/picture.js';
import { applyPicture, chosenProblem, deletePicture, gameIdFromLocation, uploadPicture } from '#lib/games/picture-upload.js';
import { pictureProblems } from '#lib/texts/en/pictures.js';
import { texts } from '../support/texts';

const t = texts.pictures;

describe('imageUrl', () => {
	it('contains the id of the picture, so that a new picture has a new address', () => {
		const game = { id: 12, imageId: 'a'.repeat(32) };
		expect(imageUrl(game, 'small')).toBe(`/games/12/image?v=${'a'.repeat(32)}&size=small`);
		expect(imageUrl(game, 'large')).toBe(`/games/12/image?v=${'a'.repeat(32)}&size=large`);
		expect(imageUrl({ ...game, imageId: 'b'.repeat(32) }, 'large')).not.toBe(imageUrl(game, 'large'));
	});

	it('is null without a picture', () => {
		expect(imageUrl({ id: 1, imageId: null }, 'large')).toBeNull();
	});

	it('encodes what does not belong in an address', () => {
		expect(imageUrl({ id: 1, imageId: 'a&b=c' }, 'large')).toBe('/games/1/image?v=a%26b%3Dc&size=large');
	});
});

describe('savedWithout', () => {
	it('says that the details are saved and the picture is not, and gives the reason', () => {
		expect(t.savedWithout(pictureProblems.pictureFormat)).toBe(
			'The details are saved, the picture isn’t: This format doesn’t work. Use a JPEG, PNG or WebP.'
		);
	});
});

describe('chosenProblem', () => {
	it('lets a picture of up to 10 MB through', () => {
		expect(chosenProblem(t, new File([new Uint8Array(1024)], 'a.jpg'))).toBeNull();
		expect(chosenProblem(t, { size: MAX_IMAGE_BYTES } as File)).toBeNull();
	});

	it('reports a larger and an empty picture without asking the server', () => {
		expect(chosenProblem(t, { size: MAX_IMAGE_BYTES + 1 } as File)).toBe(t.tooBig);
		expect(chosenProblem(t, { size: 0 } as File)).toBe(t.empty);
	});
});

describe('uploadPicture', () => {
	const file = new File([new Uint8Array([1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' });

	it('sends the picture as the body to the route of the game, as bytes and not as a form', async () => {
		const send = vi.fn(async () => Response.json({ imageId: 'x' }));
		expect(await uploadPicture(t, 7, file, send)).toEqual({ ok: true });
		const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/games/7/image');
		expect(init.method).toBe('POST');
		expect(init.body).toBe(file);
		expect(init.credentials).toBeUndefined();
		expect(init.headers).toEqual({ 'content-type': 'application/octet-stream', accept: 'application/json' });
	});

	it.each([
		[400, { message: pictureProblems.pictureFormat }, 'This format doesn’t work. Use a JPEG, PNG or WebP.'],
		[404, { message: 'This game doesn’t exist.' }, 'This game doesn’t exist.'],
		[413, { message: t.tooBig }, t.tooBig]
	])('gives the app’s message on %i', async (status, body, message) => {
		const result = await uploadPicture(t, 7, file, async () => Response.json(body, { status }));
		expect(result).toEqual({ ok: false, message });
	});

	it('gives the app’s message on 503 too, when too many pictures are waiting', async () => {
		const message = 'A lot of pictures are being processed right now. Try again in a minute.';
		const result = await uploadPicture(t, 7, file, async () => Response.json({ message }, { status: 503 }));
		expect(result).toEqual({ ok: false, message });
		// A 503 without a message (from the proxy, say) gets the general text.
		const plain = await uploadPicture(t, 7, file, async () => new Response('<html>Bad Gateway</html>', { status: 503 }));
		expect(plain).toEqual({ ok: false, message: 'The picture couldn’t be saved. Try again in a moment.' });
	});

	it('recognises a 413 without a message, from the proxy for example, as “too large”', async () => {
		const result = await uploadPicture(t, 7, file, async () => new Response('<html>Request Entity Too Large</html>', { status: 413 }));
		expect(result).toEqual({ ok: false, message: t.tooBig });
	});

	it('reports an expired sign-in', async () => {
		const result = await uploadPicture(t, 7, file, async () => Response.json({ type: 'error', status: 401 }, { status: 401 }));
		expect(result).toEqual({
			ok: false,
			expired: true,
			message: 'Your sign-in had expired. Choose the picture again.'
		});
	});

	it('reports an error of the server and a missing connection in plain words', async () => {
		const server = await uploadPicture(t, 7, file, async () => new Response('Error', { status: 500 }));
		expect(server).toEqual({ ok: false, message: 'The picture couldn’t be saved. Try again in a moment.' });
		const offline = await uploadPicture(t, 7, file, async () => {
			throw new TypeError('Failed to fetch');
		});
		expect(offline).toEqual({
			ok: false,
			message: 'The picture couldn’t be sent. Check your connection and try again.'
		});
	});

	it('only takes a message if it is text', async () => {
		const result = await uploadPicture(t, 7, file, async () => Response.json({ message: { evil: 1 } }, { status: 400 }));
		expect(result).toEqual({ ok: false, message: 'The picture couldn’t be saved. Try again in a moment.' });
	});
});

describe('deletePicture', () => {
	it('deletes with DELETE', async () => {
		const send = vi.fn(async () => new Response(null, { status: 204 }));
		expect(await deletePicture(t, 7, send)).toEqual({ ok: true });
		const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/games/7/image');
		expect(init.method).toBe('DELETE');
		expect(init.headers).toEqual({ 'content-type': 'application/octet-stream', accept: 'application/json' });
	});

	it('reports errors just like the upload', async () => {
		expect(await deletePicture(t, 7, async () => new Response(null, { status: 401 }))).toMatchObject({ ok: false, expired: true });
		expect(await deletePicture(t, 7, async () => new Response(null, { status: 502 }))).toMatchObject({
			ok: false,
			message: 'The picture couldn’t be removed. Try again in a moment.'
		});
	});
});

describe('applyPicture', () => {
	const file = new File([new Uint8Array([1, 2, 3])], 'photo.jpg');
	const calls = () => {
		const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
		return { send, methods: () => send.mock.calls.map(([, init]) => init.method) };
	};

	it('sends a chosen picture even if “remove” is set at the same time: the new picture counts', async () => {
		const { send, methods } = calls();
		expect(await applyPicture(t, 7, { file, remove: true }, send)).toEqual({ ok: true });
		expect(methods()).toEqual(['POST']);
	});

	it('removes if only that is wanted', async () => {
		const { send, methods } = calls();
		expect(await applyPicture(t, 7, { file: null, remove: true }, send)).toEqual({ ok: true });
		expect(methods()).toEqual(['DELETE']);
	});

	it('does nothing without a wish and does not ask the server', async () => {
		const { send } = calls();
		expect(await applyPicture(t, 7, { file: null, remove: false }, send)).toEqual({ ok: true });
		expect(send).not.toHaveBeenCalled();
	});

	it('checks size and emptiness before sending', async () => {
		const { send } = calls();
		const empty = new File([], 'empty.jpg');
		expect(await applyPicture(t, 7, { file: empty, remove: false }, send)).toEqual({ ok: false, message: t.empty });
		expect(send).not.toHaveBeenCalled();
	});

	it('passes the error on', async () => {
		const result = await applyPicture(t, 7, { file, remove: false }, async () => Response.json({ message: 'No' }, { status: 400 }));
		expect(result).toEqual({ ok: false, message: 'No' });
	});
});

describe('gameIdFromLocation', () => {
	it('reads the number from the target after adding', () => {
		expect(gameIdFromLocation('/games/42')).toBe(42);
		expect(gameIdFromLocation('/games/42?players=3')).toBe(42);
		expect(gameIdFromLocation('/games/new')).toBeNull();
		expect(gameIdFromLocation('/games')).toBeNull();
		expect(gameIdFromLocation('/more/archive')).toBeNull();
	});
});
