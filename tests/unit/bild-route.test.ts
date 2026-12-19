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
import { heic, inspect, picture } from '../support/pictures.js';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { DELETE, GET, POST } from '../../src/routes/(app)/spiele/[id]/bild/+server';

const origin = 'https://spiele.example.org';
let fx: ReturnType<typeof testDb>;
let root: string;
let game: number;

beforeEach(() => {
	fx = testDb();
	root = mkdtempSync(join(tmpdir(), 'brettspiele-bild-'));
	const config = loadConfig({
		ORIGIN: origin,
		DATA_DIR: root,
		BACKUP_DIR: join(root, 'backup'),
		OIDC_ISSUER: 'https://id.example.org/',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'geheim',
		SESSION_SECRET: 'x'.repeat(32)
	});
	vi.mocked(getRuntime).mockReturnValue({ db: fx.db, config });
	game = createGame(fx.db, fx.a, { title: 'Azul', locationId: createLocation(fx.db, fx.a, 'Zuhause') }).id;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

type Handler = typeof GET;
function call(
	handler: Handler,
	options: { account?: number | null; id?: string; query?: string; method?: string; body?: BodyInit | null; headers?: Record<string, string> } = {}
): Promise<Response> {
	const url = new URL(`${origin}/spiele/${options.id ?? game}/bild${options.query ?? ''}`);
	const request = new Request(url, {
		method: options.method ?? 'GET',
		body: options.body,
		headers: options.headers,
		// @ts-expect-error Node verlangt `duplex` für Streams, die DOM-Typen kennen es nicht.
		duplex: 'half'
	});
	const locals = { accountId: options.account === undefined ? fx.a : options.account };
	return Promise.resolve(
		handler({
			request,
			url,
			params: { id: options.id ?? String(game) },
			locals,
			route: { id: '/(app)/spiele/[id]/bild' }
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
const files = () => readdirSync(join(root, 'images', String(fx.a))).sort();
const thrown = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (problem) {
		return problem as { status: number };
	}
	throw new Error('Hat nicht abgelehnt');
};

describe('GET', () => {
	let id: string;
	beforeEach(async () => {
		const response = await upload(await picture('jpeg', 2000, 1000));
		id = (await response.json()).imageId;
	});

	it('liefert das Bild als WebP, mit nosniff und einem Zwischenspeicher, der nur dem Browser gehört', async () => {
		const response = await call(GET, { query: `?v=${id}&groesse=klein` });
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/webp');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
		const bytes = new Uint8Array(await response.arrayBuffer());
		expect(response.headers.get('content-length')).toBe(String(bytes.length));
		expect(await inspect(bytes)).toMatchObject({ format: 'webp', width: 160 });
	});

	it('liefert ohne Angabe die große Größe', async () => {
		const response = await call(GET, { query: `?v=${id}` });
		expect(await inspect(new Uint8Array(await response.arrayBuffer()))).toMatchObject({ width: 1200 });
		const large = await call(GET, { query: `?v=${id}&groesse=gross` });
		expect(large.status).toBe(200);
	});

	it('gibt es nicht, wenn Kennung oder Größe fehlen oder nicht stimmen', async () => {
		for (const query of ['', '?groesse=klein', `?v=${'0'.repeat(32)}`, `?v=${id}&groesse=riesig`, `?v=${id}&groesse=`, '?v=']) {
			const error = await thrown(call(GET, { query }));
			expect(error.status, query).toBe(404);
		}
	});

	it('gibt es für ein anderes Konto, ein unbekanntes Spiel und eine ungültige Nummer nicht', async () => {
		expect((await thrown(call(GET, { account: fx.b, query: `?v=${id}` }))).status).toBe(404);
		expect((await thrown(call(GET, { id: '99999', query: `?v=${id}` }))).status).toBe(404);
		for (const bad of ['abc', '0', '-1', '1.5', '1e3']) {
			expect((await thrown(call(GET, { id: bad, query: `?v=${id}` }))).status, bad).toBe(404);
		}
	});

	it('gibt die alte Adresse nach einem Wechsel nicht mehr her, die neue schon', async () => {
		const next = (await (await upload(await picture('png'))).json()).imageId;
		expect((await thrown(call(GET, { query: `?v=${id}` }))).status).toBe(404);
		expect((await call(GET, { query: `?v=${next}` })).status).toBe(200);
	});

	it('gibt es ohne Sitzung nicht', async () => {
		expect((await thrown(call(GET, { account: null, query: `?v=${id}` }))).status).toBe(401);
	});
});

describe('POST', () => {
	it('speichert das Bild und nennt seine Kennung, ohne auf den angegebenen Typ zu achten', async () => {
		const response = await upload(await picture('jpeg'), {
			headers: { 'content-type': 'text/plain', accept: 'application/json' }
		});
		expect(response.status).toBe(200);
		const { imageId: id } = await response.json();
		expect(id).toBe(imageId());
		expect(files()).toEqual([`${id}-gross.webp`, `${id}-klein.webp`]);
	});

	it('lehnt ein Format, das nicht geht, mit Meldung und Feld ab und lässt das alte Bild', async () => {
		const first = (await (await upload(await picture('jpeg'))).json()).imageId;
		const response = await upload(heic);
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			message: 'Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.',
			field: 'image'
		});
		expect(imageId()).toBe(first);
		expect(files()).toHaveLength(2);
	});

	it('lehnt ein leeres Bild ab', async () => {
		const response = await call(POST, { method: 'POST', headers: { 'content-type': 'application/octet-stream' } });
		expect(response.status).toBe(400);
		expect((await response.json()).message).toBe('Wähle ein Bild.');
	});

	it('lehnt über 10 MB mit 413 ab, ohne den Body zu lesen, wenn die Länge angekündigt ist', async () => {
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
		expect((await response.json()).message).toBe('Das Bild ist zu groß. Es darf höchstens 10 MB haben.');
		expect(pulled).toBe(0);
	});

	it('lehnt über 10 MB auch ohne Längenangabe ab und liest nicht mehr als nötig', async () => {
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

	it('lehnt ab, was der Server als zu groß abgebrochen hat', async () => {
		const body = new ReadableStream({
			start: (controller) => controller.error(Object.assign(new Error('Payload Too Large'), { status: 413 }))
		});
		const response = await upload(new Uint8Array(), { body });
		expect(response.status).toBe(413);
		expect((await response.json()).message).toContain('10 MB');
	});

	it('nimmt genau 10 MB an, wenn der Inhalt stimmt', async () => {
		const small = await picture('jpeg');
		const exact = Buffer.concat([small, Buffer.alloc(10 * 1024 * 1024 - small.length)]);
		expect((await upload(exact)).status).toBe(200);
	});

	it('gibt es für ein fremdes oder unbekanntes Spiel nicht, ohne den Body zu lesen', async () => {
		const bytes = await picture('jpeg');
		const foreign = await upload(bytes, { account: fx.b });
		expect(foreign.status).toBe(404);
		expect(await foreign.json()).toEqual({ message: 'Dieses Spiel gibt es nicht.' });
		expect((await upload(bytes, { id: '99999' })).status).toBe(404);
		expect(imageId()).toBeNull();

		let pulled = 0;
		const body = new ReadableStream({ pull: (controller) => (pulled += 1, controller.close()) }, { highWaterMark: 0 });
		expect((await upload(bytes, { account: fx.b, body })).status).toBe(404);
		expect(pulled).toBe(0);
	});

	it('gibt ohne Sitzung 401', async () => {
		expect((await thrown(upload(await picture('jpeg'), { account: null }))).status).toBe(401);
	});

	describe('wenn schon zu viele Bilder warten', () => {
		afterEach(() => vi.restoreAllMocks());

		/** Hält die Umwandlung an, füllt die Schlange und liefert den Hebel, der alles wieder laufen lässt. */
		async function fillQueue() {
			const bytes = await picture('jpeg', 400, 300);
			const games = Array.from({ length: MAX_WAITING + 1 }, (_, index) =>
				createGame(fx.db, fx.a, { title: `Spiel ${index}`, locationId: 1 }).id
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
			await vi.waitFor(() => expect(conversionLoad()).toEqual({ running: 1, waiting: MAX_WAITING }));
			return { bytes, finish: () => (release(), Promise.all(pending)) };
		}

		it('antwortet mit 503 und einer Meldung, ohne den Body zu lesen', async () => {
			const { bytes, finish } = await fillQueue();
			let pulled = 0;
			const body = new ReadableStream({ pull: (controller) => (pulled += 1, controller.enqueue(bytes)) }, { highWaterMark: 0 });
			const response = await upload(new Uint8Array(), { body });
			expect(response.status).toBe(503);
			expect(response.headers.get('retry-after')).toBe('30');
			expect(await response.json()).toEqual({
				message: 'Gerade werden viele Bilder verarbeitet. Versuch es in einer Minute noch einmal.'
			});
			expect(pulled).toBe(0);
			await finish();
			expect((await upload(bytes)).status).toBe(200);
		});

		it('antwortet auch dann mit 503, wenn die Schlange erst während des Lesens voll wird', async () => {
			// Die Vorprüfung der Route sieht noch eine freie Schlange; erst beim Umwandeln ist sie voll.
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
			expect((await response.json()).message).toContain('Gerade werden viele Bilder verarbeitet');
			await finish();
		});
	});
});

describe('DELETE', () => {
	it('entfernt das Bild und antwortet ohne Inhalt', async () => {
		await upload(await picture('jpeg'));
		const response = await call(DELETE, { method: 'DELETE' });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(imageId()).toBeNull();
		expect(files()).toEqual([]);
	});

	it('antwortet auch ohne Bild mit 204', async () => {
		expect((await call(DELETE, { method: 'DELETE' })).status).toBe(204);
	});

	it('gibt es für ein fremdes Spiel nicht und lässt das Bild', async () => {
		await upload(await picture('jpeg'));
		const response = await call(DELETE, { method: 'DELETE', account: fx.b });
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ message: 'Dieses Spiel gibt es nicht.' });
		expect(imageId()).not.toBeNull();
	});
});
