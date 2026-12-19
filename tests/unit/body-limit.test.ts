import { describe, expect, it, vi } from 'vitest';
import { BODY_LIMIT, bodyLimitProblem, limitBody } from '#lib/server/body-limit.js';

const kb = (count: number) => new Uint8Array(count * 1024).fill(97);

/** A request whose body arrives in pieces, the way the adapter delivers it. */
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
	const request = new Request('https://games.example.org/api/v1/games', {
		method: 'POST',
		headers,
		body,
		// @ts-expect-error Node demands `duplex` for streams, the DOM types do not know it.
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
	throw new Error('Did not reject');
};

describe('limitBody', () => {
	it('is 512 KB', () => {
		expect(BODY_LIMIT).toBe(512 * 1024);
	});

	it('leaves requests without a body unchanged', () => {
		for (const method of ['GET', 'HEAD', 'DELETE']) {
			const request = new Request('https://games.example.org/x', { method });
			expect(limitBody(request)).toBe(request);
		}
	});

	it('lets a body up to the limit through unchanged and keeps method, address and headers', async () => {
		const text = JSON.stringify({ title: 'Azul' });
		const original = new Request('https://games.example.org/api/v1/games?x=1', {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: 'Bearer secret' },
			body: text
		});
		const limited = limitBody(original);
		expect(limited.method).toBe('POST');
		expect(limited.url).toBe('https://games.example.org/api/v1/games?x=1');
		expect(limited.headers.get('authorization')).toBe('Bearer secret');
		expect(await limited.text()).toBe(text);
	});

	it('allows exactly 512 KB and rejects one byte more', async () => {
		const exact = streamed([kb(256), kb(256)]);
		expect((await limitBody(exact.request).arrayBuffer()).byteLength).toBe(512 * 1024);
		const over = streamed([kb(256), kb(256), new Uint8Array([1])]);
		const error = await rejection(limitBody(over.request).arrayBuffer());
		expect(error.status).toBe(413);
	});

	it('rejects a body whose stated length exceeds the limit without reading it', async () => {
		const { request, source } = streamed([kb(1)], { 'content-length': String(600 * 1024) });
		const error = await rejection(limitBody(request).text());
		expect(error.status).toBe(413);
		expect(error.body.message).toBe('The request is too large.');
		expect(source.pulled).toBe(0);
	});

	it('also rejects a body without a stated length as soon as it exceeds the limit', async () => {
		const { request } = streamed([kb(200), kb(200), kb(200)]);
		const error = await rejection(limitBody(request).text());
		expect(error.status).toBe(413);
	});

	it('does not cut the connection: the source is not cancelled, so that the answer still arrives', async () => {
		const { request, source } = streamed([kb(300), kb(300), kb(300)]);
		await rejection(limitBody(request).text());
		expect(source.cancelled).toBe(false);
	});

	it('cancels the source if the reader cancels', async () => {
		const { request, source } = streamed([kb(1), kb(1)]);
		const reader = limitBody(request).body!.getReader();
		await reader.read();
		await reader.cancel();
		expect(source.cancelled).toBe(true);
	});

	it('copes with an invalid stated length', async () => {
		const { request } = streamed([kb(1)], { 'content-length': 'lots' });
		expect((await limitBody(request).arrayBuffer()).byteLength).toBe(1024);
	});

	it('takes a limit of one’s own', async () => {
		const { request } = streamed([kb(2)]);
		expect((await rejection(limitBody(request, 1024).text())).status).toBe(413);
	});

	it('keeps the abort signal of the request', async () => {
		const controller = new AbortController();
		const request = new Request('https://games.example.org/x', {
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
	it('stays silent if the limit of the server is enough for pictures up to 10 MB', () => {
		for (const value of ['11M', '10M', '10240K', '10485760', '12582912', '1G', 'Infinity', ' 11M ', '11m']) {
			expect(bodyLimitProblem(value), value).toBeNull();
		}
	});

	it('reports a missing variable: the server would then accept only 512 KB', () => {
		for (const value of [undefined, '']) {
			const problem = bodyLimitProblem(value);
			expect(problem, String(value)).toContain('BODY_SIZE_LIMIT is missing');
			expect(problem).toContain('512 KB');
			expect(problem).toContain('BODY_SIZE_LIMIT=11M');
		}
	});

	it('reports a value that is too small', () => {
		for (const value of ['512K', '1M', '10485759', '9M', '100000']) {
			const problem = bodyLimitProblem(value);
			expect(problem, value).toContain('BODY_SIZE_LIMIT is too small');
			expect(problem).toContain('BODY_SIZE_LIMIT=11M');
		}
	});

	it('stays silent for a value that the server does not accept anyway (it does not start then)', () => {
		expect(bodyLimitProblem('lots')).toBeNull();
	});
});
