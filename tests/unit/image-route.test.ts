import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { loadConfig } from '#lib/server/config.js';
import { createGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { conversionLoad, MAX_WAITING, saveImage } from '#lib/server/images.js';
import { testDb } from '../support/db.js';
import { until } from '../support/until.js';
import { heic, inspect, picture } from '../support/pictures.js';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import type { Owner } from '#lib/server/scope.js';
import { DELETE, GET, POST } from '../../src/routes/(app)/games/[id]/image/+server';
import { inEnglish } from '../support/texts';

const origin = 'https://games.example.org';
let fx: ReturnType<typeof testDb>;
let root: string;
let game: number;

beforeEach(() => {
	fx = testDb();
	root = mkdtempSync(join(tmpdir(), 'boardrobe-picture-'));
	const config = loadConfig({
		ORIGIN: origin,
		DATA_DIR: root,
		BACKUP_DIR: join(root, 'backup'),
		OIDC_ISSUER: 'https://id.example.org/',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'secret',
		SESSION_SECRET: 'x'.repeat(32)
	});
	vi.mocked(getRuntime).mockReturnValue({ db: fx.db, config });
	game = createGame(fx.db, fx.a, { title: 'Azul', locationId: createLocation(fx.db, fx.a, 'Home') }).id;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

type Handler = typeof GET;
function call(
	handler: Handler,
	options: { account?: Owner | null; id?: string; query?: string; method?: string; body?: BodyInit | null; headers?: Record<string, string> } = {}
): Promise<Response> {
	const url = new URL(`${origin}/games/${options.id ?? game}/image${options.query ?? ''}`);
	const request = new Request(url, {
		method: options.method ?? 'GET',
		body: options.body,
		headers: options.headers,
		// @ts-expect-error Node demands `duplex` for streams, the DOM types do not know it.
		duplex: 'half'
	});
	const locals = { ...inEnglish, owner: options.account === undefined ? fx.a : options.account };
	return Promise.resolve(
		handler({
			request,
			url,
			params: { id: options.id ?? String(game) },
			locals,
			route: { id: '/(app)/games/[id]/image' }
		} as unknown as Parameters<Handler>[0])
	);
}
const upload = (bytes: Uint8Array, options: Parameters<typeof call>[1] = {}) =>
	call(POST, {
		method: 'POST',
		body: bytes as BodyInit,
		headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
		...options
	});
const imageId = () => getGame(fx.db, fx.a, game).imageId;
const files = () => readdirSync(join(root, 'images', String(fx.a.accountId))).sort();
const thrown = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (problem) {
		return problem as { status: number };
	}
	throw new Error('Did not reject');
};

describe('GET', () => {
	let id: string;
	beforeEach(async () => {
		const response = await upload(await picture('jpeg', 2000, 1000));
		id = (await response.json()).imageId;
	});

	it('returns the picture as WebP, with nosniff and a cache that belongs only to the browser', async () => {
		const response = await call(GET, { query: `?v=${id}&size=small` });
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/webp');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
		const bytes = new Uint8Array(await response.arrayBuffer());
		expect(response.headers.get('content-length')).toBe(String(bytes.length));
		expect(await inspect(bytes)).toMatchObject({ format: 'webp', width: 160 });
	});

	it('returns the large size if none is given', async () => {
		const response = await call(GET, { query: `?v=${id}` });
		expect(await inspect(new Uint8Array(await response.arrayBuffer()))).toMatchObject({ width: 1200 });
		const large = await call(GET, { query: `?v=${id}&size=large` });
		expect(large.status).toBe(200);
	});

	it('does not exist if identifier or size are missing or wrong', async () => {
		for (const query of ['', '?size=small', `?v=${'0'.repeat(32)}`, `?v=${id}&size=huge`, `?v=${id}&size=`, '?v=']) {
			const error = await thrown(call(GET, { query }));
			expect(error.status, query).toBe(404);
		}
	});

	it('does not exist for another account, an unknown game and an invalid id', async () => {
		expect((await thrown(call(GET, { account: fx.b, query: `?v=${id}` }))).status).toBe(404);
		expect((await thrown(call(GET, { id: '99999', query: `?v=${id}` }))).status).toBe(404);
		for (const bad of ['abc', '0', '-1', '1.5', '1e3']) {
			expect((await thrown(call(GET, { id: bad, query: `?v=${id}` }))).status, bad).toBe(404);
		}
	});

	it('no longer hands out the old address after a change, but does hand out the new one', async () => {
		const next = (await (await upload(await picture('png'))).json()).imageId;
		expect((await thrown(call(GET, { query: `?v=${id}` }))).status).toBe(404);
		expect((await call(GET, { query: `?v=${next}` })).status).toBe(200);
	});

	it('does not exist without a session', async () => {
		expect((await thrown(call(GET, { account: null, query: `?v=${id}` }))).status).toBe(401);
	});
});

describe('POST', () => {
	it('stores the picture and returns its identifier without regard to the declared type', async () => {
		const response = await upload(await picture('jpeg'), {
			headers: { 'content-type': 'text/plain', accept: 'application/json' }
		});
		expect(response.status).toBe(200);
		const { imageId: id } = await response.json();
		expect(id).toBe(imageId());
		expect(files()).toEqual([`${id}-large.webp`, `${id}-small.webp`]);
	});

	it('rejects a format that does not work with message and field and leaves the old picture', async () => {
		const first = (await (await upload(await picture('jpeg'))).json()).imageId;
		const response = await upload(heic);
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			message: 'This format doesn’t work. Use a JPEG, PNG or WebP.',
			field: 'image'
		});
		expect(imageId()).toBe(first);
		expect(files()).toHaveLength(2);
	});

	it('rejects an empty picture', async () => {
		const response = await call(POST, { method: 'POST', headers: { 'content-type': 'application/octet-stream' } });
		expect(response.status).toBe(400);
		expect((await response.json()).message).toBe('Choose a picture.');
	});

	it('rejects more than 10 MB with 413 without reading the body if the length is announced', async () => {
		let pulled = 0;
		const body = new ReadableStream({
			pull(controller) {
				pulled += 1;
				controller.enqueue(new Uint8Array(1024));
			}
		}, { highWaterMark: 0 });
		const response = await upload(new Uint8Array(), {
			body,
			headers: { 'content-type': 'application/octet-stream', 'content-length': String(10 * 1024 * 1024 + 1) }
		});
		expect(response.status).toBe(413);
		expect((await response.json()).message).toBe('The picture is too large. The limit is 10 MB.');
		expect(pulled).toBe(0);
	});

	it('rejects more than 10 MB even without a stated length and reads no more than necessary', async () => {
		let sent = 0;
		const body = new ReadableStream({
			pull(controller) {
				sent += 1024 * 1024;
				controller.enqueue(new Uint8Array(1024 * 1024));
			}
		}, { highWaterMark: 0 });
		const response = await upload(new Uint8Array(), { body });
		expect(response.status).toBe(413);
		expect(sent).toBeLessThanOrEqual(11 * 1024 * 1024);
	});

	it('rejects what the server cut off as too large', async () => {
		const body = new ReadableStream({
			start: (controller) => controller.error(Object.assign(new Error('Payload Too Large'), { status: 413 }))
		});
		const response = await upload(new Uint8Array(), { body });
		expect(response.status).toBe(413);
		expect((await response.json()).message).toContain('10 MB');
	});

	it('accepts exactly 10 MB if the content is right', async () => {
		const small = await picture('jpeg');
		const exact = Buffer.concat([small, Buffer.alloc(10 * 1024 * 1024 - small.length)]);
		expect((await upload(exact)).status).toBe(200);
	});

	it('does not exist for a game that is unknown or belongs to someone else, without reading the body', async () => {
		const bytes = await picture('jpeg');
		const foreign = await upload(bytes, { account: fx.b });
		expect(foreign.status).toBe(404);
		expect(await foreign.json()).toEqual({ message: 'This game doesn’t exist.' });
		expect((await upload(bytes, { id: '99999' })).status).toBe(404);
		expect(imageId()).toBeNull();

		let pulled = 0;
		const body = new ReadableStream({ pull: (controller) => (pulled += 1, controller.close()) }, { highWaterMark: 0 });
		expect((await upload(bytes, { account: fx.b, body })).status).toBe(404);
		expect(pulled).toBe(0);
	});

	it('gives 401 without a session', async () => {
		expect((await thrown(upload(await picture('jpeg'), { account: null }))).status).toBe(401);
	});

	describe('when too many pictures are already waiting', () => {
		afterEach(() => vi.restoreAllMocks());

		/** Halts the conversion, fills the queue and returns the lever that sets everything going again. */
		async function fillQueue() {
			const bytes = await picture('jpeg', 400, 300);
			const games = Array.from({ length: MAX_WAITING + 1 }, (_, index) =>
				createGame(fx.db, fx.a, { title: `Game ${index}`, locationId: 1 }).id
			);
			const proto = Object.getPrototypeOf(sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }));
			const original = proto.toBuffer;
			let release!: () => void;
			const gate = new Promise<void>((resolve) => (release = resolve));
			let held = false;
			vi.spyOn(proto, 'toBuffer').mockImplementation(function (this: unknown, ...args: unknown[]) {
				const run = () => (original as (...a: unknown[]) => Promise<Buffer>).apply(this, args);
				if (held) return run();
				held = true;
				return gate.then(run);
			});
			const config = vi.mocked(getRuntime)().config;
			const pending = games.map((id) => saveImage(fx.db, config, fx.a, id, bytes));
			await until(() => conversionLoad().waiting === MAX_WAITING);
			expect(conversionLoad()).toEqual({ running: 1, waiting: MAX_WAITING });
			return { bytes, finish: () => (release(), Promise.all(pending)) };
		}

		it('answers with 503 and a message without reading the body', async () => {
			const { bytes, finish } = await fillQueue();
			let pulled = 0;
			const body = new ReadableStream({ pull: (controller) => (pulled += 1, controller.enqueue(bytes)) }, { highWaterMark: 0 });
			const response = await upload(new Uint8Array(), { body });
			expect(response.status).toBe(503);
			expect(response.headers.get('retry-after')).toBe('30');
			expect(await response.json()).toEqual({
				message: 'A lot of pictures are being processed right now. Try again in a minute.'
			});
			expect(pulled).toBe(0);
			await finish();
			expect((await upload(bytes)).status).toBe(200);
		});

		it('also answers with 503 if the queue becomes full only while reading', async () => {
			// The route’s first check still sees a free queue; only at the conversion is it full.
			const bytes = await picture('jpeg', 400, 300);
			let finish!: () => Promise<unknown>;
			const body = new ReadableStream<Uint8Array>(
				{
					async pull(controller) {
						({ finish } = await fillQueue());
						controller.enqueue(bytes);
						controller.close();
					}
				},
				{ highWaterMark: 0 }
			);
			const response = await upload(new Uint8Array(), { body });
			expect(response.status).toBe(503);
			expect((await response.json()).message).toContain('A lot of pictures are being processed right now');
			await finish();
		});
	});
});

describe('DELETE', () => {
	it('removes the picture and answers without content', async () => {
		await upload(await picture('jpeg'));
		const response = await call(DELETE, { method: 'DELETE' });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(imageId()).toBeNull();
		expect(files()).toEqual([]);
	});

	it('answers with 204 even without a picture', async () => {
		expect((await call(DELETE, { method: 'DELETE' })).status).toBe(204);
	});

	it('does not exist for someone else’s game and leaves the picture', async () => {
		await upload(await picture('jpeg'));
		const response = await call(DELETE, { method: 'DELETE', account: fx.b });
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ message: 'This game doesn’t exist.' });
		expect(imageId()).not.toBeNull();
	});
});
