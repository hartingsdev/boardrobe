import { expect, test } from '../support/test';

test('GET /healthz answers with 200 and {"ok":true}', async ({ request }) => {
	const response = await request.get('/healthz');
	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({ ok: true });
});
