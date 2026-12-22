import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { timeInBerlin, todayInBerlin } from '#lib/shared/dates.js';
import { texts } from '../support/texts';

describe('a day in words', () => {
	it('writes days in British English and independently of the time zone', () => {
		expect(texts.formats.day('2026-12-01')).toBe('1 Dec 2026');
	});
});

describe('todayInBerlin', () => {
	it('uses Berlin time, in winter and in summer', () => {
		expect(todayInBerlin(new Date('2026-12-18T23:30:00Z'))).toBe('2026-12-19');
		expect(todayInBerlin(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02');
	});

	it('changes exactly at midnight in Berlin', () => {
		expect(todayInBerlin(new Date('2026-12-18T22:59:59Z'))).toBe('2026-12-18');
		expect(todayInBerlin(new Date('2026-12-18T23:00:00Z'))).toBe('2026-12-19');
		expect(todayInBerlin(new Date('2026-07-01T21:59:59Z'))).toBe('2026-07-01');
		expect(todayInBerlin(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
	});

	it('returns year, month and day with leading zeros', () => {
		expect(todayInBerlin(new Date('2026-01-05T09:00:00Z'))).toBe('2026-01-05');
	});

	it('gives the time in Berlin, on 24 hours with leading zeros', () => {
		expect(timeInBerlin(new Date('2026-12-18T23:05:09Z'))).toBe('00:05:09');
		expect(timeInBerlin(new Date('2026-07-01T12:30:00Z'))).toBe('14:30:00');
	});

	it('belongs in a module without server and Node imports, so that the browser can use it', () => {
		const source = readFileSync(new URL('../../src/lib/shared/dates.ts', import.meta.url), 'utf8');
		expect(source).not.toMatch(/^\s*import\b/mu);
		expect(source).not.toMatch(/\bnode:|better-sqlite3|#lib\/server/u);
	});
});
