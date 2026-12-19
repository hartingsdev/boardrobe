import { describe, expect, it, vi } from 'vitest';
import { BODY_LIMIT, bodyLimitProblem, limitBody } from '#lib/server/body-limit.js';

const kb = (count: number) => new Uint8Array(count * 1024).fill(97);

/** Eine Anfrage, deren Body in Stücken kommt, so wie ihn der Adapter liefert. */
function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}) {
	const source = { cancelled: false, pulled: 0 };
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			source.pulled += 1;
			const next = chunks.shift();
			if (next) controller.enqueue(next);
			else controller.close();
		},
		cancel() {
			source.cancelled = true;
		}
	}, { highWaterMark: 0 });
	const request = new Request('https://spiele.example.org/api/v1/games', {
		method: 'POST',
		headers,
		body,
		// @ts-expect-error Node verlangt `duplex` für Streams, die DOM-Typen kennen es nicht.
		duplex: 'half'
	});
	return { request, source };
}

const rejection = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (thrown) {
		return thrown as { status: number; body: { message: string } };
	}
	throw new Error('Hat nicht abgelehnt');
};

describe('limitBody', () => {
	it('gilt 512 KB', () => {
		expect(BODY_LIMIT).toBe(512 * 1024);
	});

	it('lässt Anfragen ohne Body unverändert', () => {
		for (const method of ['GET', 'HEAD', 'DELETE']) {
			const request = new Request('https://spiele.example.org/x', { method });
			expect(limitBody(request)).toBe(request);
		}
	});

	it('lässt einen Body bis zur Grenze unverändert durch und behält Methode, Adresse und Kopfzeilen', async () => {
		const text = JSON.stringify({ titel: 'Azul' });
		const original = new Request('https://spiele.example.org/api/v1/games?x=1', {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: 'Bearer geheim' },
			body: text
		});
		const limited = limitBody(original);
		expect(limited.method).toBe('POST');
		expect(limited.url).toBe('https://spiele.example.org/api/v1/games?x=1');
		expect(limited.headers.get('authorization')).toBe('Bearer geheim');
		expect(await limited.text()).toBe(text);
	});

	it('lässt genau 512 KB zu und lehnt ein Byte mehr ab', async () => {
		const exact = streamed([kb(256), kb(256)]);
		expect((await limitBody(exact.request).arrayBuffer()).byteLength).toBe(512 * 1024);
		const over = streamed([kb(256), kb(256), new Uint8Array([1])]);
		const error = await rejection(limitBody(over.request).arrayBuffer());
		expect(error.status).toBe(413);
	});

	it('lehnt einen Body ab, dessen angegebene Länge die Grenze übersteigt, ohne ihn zu lesen', async () => {
		const { request, source } = streamed([kb(1)], { 'content-length': String(600 * 1024) });
		const error = await rejection(limitBody(request).text());
		expect(error.status).toBe(413);
		expect(error.body.message).toBe('Die Anfrage ist zu groß.');
		expect(source.pulled).toBe(0);
	});

	it('lehnt auch einen Body ohne Längenangabe ab, sobald er die Grenze übersteigt', async () => {
		const { request } = streamed([kb(200), kb(200), kb(200)]);
		const error = await rejection(limitBody(request).text());
		expect(error.status).toBe(413);
	});

	it('trennt die Verbindung nicht: Die Quelle wird nicht abgebrochen, damit die Antwort noch ankommt', async () => {
		const { request, source } = streamed([kb(300), kb(300), kb(300)]);
		await rejection(limitBody(request).text());
		expect(source.cancelled).toBe(false);
	});

	it('bricht die Quelle ab, wenn der Leser abbricht', async () => {
		const { request, source } = streamed([kb(1), kb(1)]);
		const reader = limitBody(request).body!.getReader();
		await reader.read();
		await reader.cancel();
		expect(source.cancelled).toBe(true);
	});

	it('verträgt eine ungültige Längenangabe', async () => {
		const { request } = streamed([kb(1)], { 'content-length': 'viel' });
		expect((await limitBody(request).arrayBuffer()).byteLength).toBe(1024);
	});

	it('nimmt eine eigene Grenze', async () => {
		const { request } = streamed([kb(2)]);
		expect((await rejection(limitBody(request, 1024).text())).status).toBe(413);
	});

	it('hält die Abbruchmeldung der Anfrage', async () => {
		const controller = new AbortController();
		const request = new Request('https://spiele.example.org/x', {
			method: 'POST',
			body: 'x',
			signal: controller.signal
		});
		const limited = limitBody(request);
		const listener = vi.fn();
		limited.signal.addEventListener('abort', listener);
		controller.abort();
		expect(listener).toHaveBeenCalledOnce();
	});
});

describe('bodyLimitProblem', () => {
	it('schweigt, wenn das Limit des Servers für Bilder bis 10 MB reicht', () => {
		for (const value of ['11M', '10M', '10240K', '10485760', '12582912', '1G', 'Infinity', ' 11M ', '11m']) {
			expect(bodyLimitProblem(value), value).toBeNull();
		}
	});

	it('meldet eine fehlende Variable: Der Server nähme dann nur 512 KB an', () => {
		for (const value of [undefined, '']) {
			const problem = bodyLimitProblem(value);
			expect(problem, String(value)).toContain('BODY_SIZE_LIMIT fehlt');
			expect(problem).toContain('512 KB');
			expect(problem).toContain('BODY_SIZE_LIMIT=11M');
		}
	});

	it('meldet einen zu kleinen Wert', () => {
		for (const value of ['512K', '1M', '10485759', '9M', '100000']) {
			const problem = bodyLimitProblem(value);
			expect(problem, value).toContain('BODY_SIZE_LIMIT ist zu klein');
			expect(problem).toContain('BODY_SIZE_LIMIT=11M');
		}
	});

	it('schweigt bei einem Wert, den der Server ohnehin nicht annimmt (er startet dann nicht)', () => {
		expect(bodyLimitProblem('viel')).toBeNull();
	});
});
