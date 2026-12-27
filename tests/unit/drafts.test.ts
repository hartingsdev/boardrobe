import { describe, expect, it } from 'vitest';
import { clearDrafts, dropDraft, dropForeignDrafts, readDraft, readKept, writeDraft, writeKept } from '#lib/games/drafts.js';

function memory(entries: Record<string, string> = {}): Storage {
	const map = new Map(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		key: (index) => [...map.keys()][index] ?? null,
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => void map.set(key, value),
		removeItem: (key) => void map.delete(key),
		clear: () => map.clear()
	};
}

const place = { account: 1, url: '/diary/new?game=5' };

describe('drafts', () => {
	it('only come back at the same address and in the same account', () => {
		const storage = memory();
		expect(writeDraft(storage, 'play', place, { note: 'Rematch' })).toBe(true);
		expect(readDraft(storage, 'play', place)).toEqual({ note: 'Rematch' });
		expect(readDraft(storage, 'game', place)).toBeNull();
		expect(readDraft(storage, 'play', { ...place, url: '/diary/new?game=6' })).toBeNull();
		expect(readDraft(storage, 'play', { ...place, account: 2 })).toBeNull();
	});

	it('of other accounts disappear, own ones and foreign entries of the storage stay', () => {
		const storage = memory({ 'sveltekit:scroll': '{}' });
		writeDraft(storage, 'play', place, 'a');
		writeDraft(storage, 'game', { ...place, account: 2 }, 'b');
		dropForeignDrafts(storage, 1);
		expect(readDraft(storage, 'play', place)).toBe('a');
		expect(storage.length).toBe(2);
	});

	it('can be deleted one by one and all at once', () => {
		const storage = memory({ 'sveltekit:scroll': '{}' });
		for (const form of ['play', 'game', 'name']) writeDraft(storage, form, place, form);
		dropDraft(storage, 'game');
		expect(readDraft(storage, 'game', place)).toBeNull();
		expect(readDraft(storage, 'play', place)).toBe('play');
		clearDrafts(storage);
		expect(storage.length).toBe(1);
		expect(storage.getItem('sveltekit:scroll')).toBe('{}');
	});

	it('survive a broken or blocked storage', () => {
		const storage = memory({ 'draft:play': 'not JSON' });
		expect(readDraft(storage, 'play', place)).toBeNull();
		dropForeignDrafts(storage, 1);
		expect(storage.length).toBe(0);
		const full = { ...memory(), setItem: () => { throw new Error('full'); } } as Storage;
		expect(writeDraft(full, 'play', place, 'a')).toBe(false);
		expect(writeDraft(null, 'play', place, 'a')).toBe(false);
		expect(readDraft(null, 'play', place)).toBeNull();
		clearDrafts(null);
	});

	it('keep several additions for one address, and nothing once none is left', () => {
		const storage = memory();
		const both = [{ number: 1, values: 'a' }, { number: 2, values: 'b' }];
		expect(writeKept(storage, 'play', place, both)).toBe(true);
		expect(readKept(storage, 'play', place)).toEqual(both);
		expect(readKept(storage, 'play', { ...place, account: 2 })).toEqual([]);
		expect(writeKept(storage, 'play', place, [])).toBe(true);
		expect(storage.length).toBe(0);
		expect(readKept(null, 'play', place)).toEqual([]);
	});
});
