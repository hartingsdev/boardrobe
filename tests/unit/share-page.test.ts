import { afterEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { listLinks, readerForLink } from '#lib/server/auth/links.js';
import { getRuntime } from '#lib/server/runtime.js';
import { actions, load } from '../../src/routes/(app)/more/share/+page.server';
import { inEnglish } from '../support/texts';

afterEach(() => vi.useRealTimers());

function setUp() {
	vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00.000Z'), toFake: ['Date'] });
	const { db, a, b } = testDb();
	const config = { origin: new URL('https://games.example.org') };
	vi.mocked(getRuntime).mockReturnValue({ db, config } as unknown as ReturnType<typeof getRuntime>);
	const send = (action: 'create' | 'delete', fields: Record<string, string>, owner = a, background = true) =>
		actions[action]({
			locals: { ...inEnglish, owner },
			request: new Request('https://games.example.org/more/share', {
				method: 'POST',
				headers: background ? { 'x-sveltekit-action': 'true' } : {},
				body: new URLSearchParams(fields)
			})
		} as unknown as Parameters<(typeof actions)['create']>[0]);
	const data = (owner = a) => load({ locals: { ...inEnglish, owner } } as unknown as Parameters<typeof load>[0]);
	return { db, a, b, send, data };
}

describe('the page “Share your shelf”', () => {
	it('gives the address of a new link in the answer to its form, and never again', async () => {
		const { db, a, send, data } = setUp();
		const made = (await send('create', { note: 'New year', shownName: 'Kim', lifetime: '7' })) as { url: string };
		expect(made.url).toMatch(/^https:\/\/games\.example\.org\/s\/[\w-]{43}$/);
		const token = made.url.split('/').at(-1)!;
		expect(readerForLink(db, token, new Date())!.shownName).toBe('Kim');
		const page = await data();
		expect(JSON.stringify(page)).not.toContain(token);
		expect(page).toMatchObject({
			today: '2026-12-20',
			links: [{ note: 'New year', shownName: 'Kim', created: '2026-12-20', expiresOn: '2026-12-26', expired: false }]
		});
		vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));
		expect(await data()).toMatchObject({ links: [{ expired: true }] });
		expect(listLinks(db, a)).toHaveLength(1);
	});

	it('creates nothing for a form that is not sent in the background, where nobody would see the link', async () => {
		const { db, a, send } = setUp();
		await expect(async () => send('create', { lifetime: '7' }, a, false)).rejects.toMatchObject({ status: 400 });
		expect(listLinks(db, a)).toEqual([]);
	});

	it('reports what is wrong with the field it belongs to', async () => {
		const { send } = setUp();
		expect(await send('create', { lifetime: '8' })).toMatchObject({ status: 400, data: { field: 'lifetime' } });
		expect(await send('create', { lifetime: '7', note: 'n'.repeat(61) })).toMatchObject({ status: 400, data: { field: 'note' } });
	});

	it('deletes a link of the account; one of somebody else does not exist', async () => {
		const { db, a, b, send } = setUp();
		await send('create', { lifetime: '7' });
		const [{ id }] = listLinks(db, a);
		await expect(send('delete', { id: String(id) }, b)).rejects.toMatchObject({ status: 404 });
		await send('delete', { id: String(id) });
		expect(listLinks(db, a)).toEqual([]);
	});
});
