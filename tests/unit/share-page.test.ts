import { afterEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { listLinks, listLinksWithToken, readerForLink } from '#lib/server/auth/links.js';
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
	it('gives the owner the address of every link that works, again and again', async () => {
		const { db, a, send, data } = setUp();
		const made = (await send('create', { note: 'New year', shownName: 'Kim', lifetime: '7' })) as { id: number };
		const [{ id, token }] = listLinksWithToken(db, a);
		// Which one is new; its address comes with the list.
		expect(made).toEqual({ id });
		expect(readerForLink(db, token, new Date())!.shownName).toBe('Kim');
		expect(await data()).toEqual({
			today: '2026-12-20',
			links: [{ id, url: `https://games.example.org/s/${token}`, note: 'New year', shownName: 'Kim', created: '2026-12-20', time: null, expiresOn: '2026-12-26', expired: false }]
		});
		vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));
		const later = await data();
		expect(later).toMatchObject({ links: [{ id, url: null, expired: true }] });
		expect(JSON.stringify(later)).not.toContain(token);
	});

	it('leads a form sent without JavaScript to the page, so that loading it again makes no second link', async () => {
		const { db, a, send } = setUp();
		const sent = send('create', { lifetime: '7' }, a, false);
		await expect(sent).rejects.toMatchObject({ status: 303, location: expect.stringMatching(/^\/more\/share#link-\d+$/) });
		expect(listLinks(db, a)).toHaveLength(1);
		// What was wrong is shown on the spot, with what was entered.
		const entered = { note: 'n'.repeat(61), shownName: 'Kim', lifetime: 'none' };
		expect(await send('create', entered, a, false)).toMatchObject({ status: 400, data: { field: 'note', values: entered } });
		expect(listLinks(db, a)).toHaveLength(1);
	});

	it('gives links that would look the same the time they were made, as exactly as needed', async () => {
		const { send, data } = setUp();
		const times = async () => (await data())!.links.map(({ time }: { time: string | null }) => time);
		const make = async (at: string, note = '') => {
			vi.setSystemTime(new Date(at));
			await send('create', { lifetime: 'none', note });
		};
		await make('2026-12-19T12:00:00Z');
		await make('2026-12-20T12:00:00Z');
		await make('2026-12-20T12:01:00Z', 'Kim');
		// Another day or another note is enough.
		expect(await times()).toEqual([null, null, null]);
		await make('2026-12-20T13:05:10Z');
		expect(await times()).toEqual(['14:05', null, '13:00', null]);
		await make('2026-12-20T13:05:40Z');
		await make('2026-12-20T13:06:00Z', 'Kim');
		expect(await times()).toEqual(['14:06', '14:05:40', '14:05:10', '13:01', '13:00', null]);
	});

	it('shows a link to nobody but the account that made it', async () => {
		const { b, send, data } = setUp();
		await send('create', { lifetime: '7' });
		expect(await data(b)).toEqual({ today: '2026-12-20', links: [] });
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
