import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { todayInBerlin } from '#lib/games/dates.js';

describe('todayInBerlin', () => {
	it('rechnet nach Berliner Zeit, im Winter und im Sommer', () => {
		expect(todayInBerlin(new Date('2026-12-18T23:30:00Z'))).toBe('2026-12-19');
		expect(todayInBerlin(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02');
	});

	it('wechselt genau um Mitternacht in Berlin', () => {
		expect(todayInBerlin(new Date('2026-12-18T22:59:59Z'))).toBe('2026-12-18');
		expect(todayInBerlin(new Date('2026-12-18T23:00:00Z'))).toBe('2026-12-19');
		expect(todayInBerlin(new Date('2026-07-01T21:59:59Z'))).toBe('2026-07-01');
		expect(todayInBerlin(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
	});

	it('liefert Jahr, Monat und Tag mit führenden Nullen', () => {
		expect(todayInBerlin(new Date('2026-01-05T09:00:00Z'))).toBe('2026-01-05');
	});

	it('gehört in ein Modul ohne Server- und Node-Importe, damit der Browser es nutzen kann', () => {
		const source = readFileSync(new URL('../../src/lib/games/dates.ts', import.meta.url), 'utf8');
		expect(source).not.toMatch(/^\s*import\b/mu);
		expect(source).not.toMatch(/\bnode:|better-sqlite3|#lib\/server/u);
	});
});
