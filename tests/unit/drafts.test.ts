import { describe, expect, it } from 'vitest';
import { clearDrafts, dropDraft, dropForeignDrafts, readDraft, writeDraft } from '#lib/games/drafts.js';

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

const place = { account: 1, url: '/tagebuch/neu?spiel=5' };

describe('Entwürfe', () => {
	it('kommen nur auf derselben Adresse und im selben Konto zurück', () => {
		const storage = memory();
		expect(writeDraft(storage, 'partie', place, { note: 'Rache' })).toBe(true);
		expect(readDraft(storage, 'partie', place)).toEqual({ note: 'Rache' });
		expect(readDraft(storage, 'spiel', place)).toBeNull();
		expect(readDraft(storage, 'partie', { ...place, url: '/tagebuch/neu?spiel=6' })).toBeNull();
		expect(readDraft(storage, 'partie', { ...place, account: 2 })).toBeNull();
	});

	it('anderer Konten verschwinden, eigene und fremde Einträge der Ablage bleiben', () => {
		const storage = memory({ 'sveltekit:scroll': '{}' });
		writeDraft(storage, 'partie', place, 'a');
		writeDraft(storage, 'spiel', { ...place, account: 2 }, 'b');
		dropForeignDrafts(storage, 1);
		expect(readDraft(storage, 'partie', place)).toBe('a');
		expect(storage.length).toBe(2);
	});

	it('lassen sich einzeln und alle löschen', () => {
		const storage = memory({ 'sveltekit:scroll': '{}' });
		for (const form of ['partie', 'spiel', 'name']) writeDraft(storage, form, place, form);
		dropDraft(storage, 'spiel');
		expect(readDraft(storage, 'spiel', place)).toBeNull();
		expect(readDraft(storage, 'partie', place)).toBe('partie');
		clearDrafts(storage);
		expect(storage.length).toBe(1);
		expect(storage.getItem('sveltekit:scroll')).toBe('{}');
	});

	it('überstehen eine kaputte oder gesperrte Ablage', () => {
		const storage = memory({ 'entwurf:partie': 'kein JSON' });
		expect(readDraft(storage, 'partie', place)).toBeNull();
		dropForeignDrafts(storage, 1);
		expect(storage.length).toBe(0);
		const full = { ...memory(), setItem: () => { throw new Error('voll'); } } as Storage;
		expect(writeDraft(full, 'partie', place, 'a')).toBe(false);
		expect(writeDraft(null, 'partie', place, 'a')).toBe(false);
		expect(readDraft(null, 'partie', place)).toBeNull();
		clearDrafts(null);
	});
});
