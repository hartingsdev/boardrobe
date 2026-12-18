import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	gameInputPatchSchema,
	gameInputSchema,
	nameSchema,
	textKey
} from '#lib/games/types.js';

describe('textKey', () => {
	it('fasst Leerraum zusammen, kürzt und schreibt klein', () => {
		expect(textKey('  FLÜGEL  schlag ')).toBe('flügel schlag');
	});

	it('normalisiert Unicode (NFKC), sodass gleich aussehende Namen gleich werden', () => {
		expect(textKey('U\u0308bung')).toBe(textKey('\u00dcbung'));
		expect(textKey('ﬁsch')).toBe('fisch');
		expect(textKey('Haus\u00a0\u00a0Garten')).toBe('haus garten');
	});

	it('behandelt Tabulatoren und Zeilenumbrüche wie Leerzeichen', () => {
		expect(textKey('Siedler\tvon\nCatan')).toBe('siedler von catan');
	});
});

describe('types.ts im Browser', () => {
	it('importiert nichts vom Server', () => {
		const source = readFileSync(new URL('../../src/lib/games/types.ts', import.meta.url), 'utf8');
		const imports = [...source.matchAll(/^\s*(?:import|export)\b[^;]*?from\s+['"]([^'"]+)['"]/gmu)];
		expect(imports.map((match) => match[1]).every((name) => name === 'zod')).toBe(true);
		expect(source).not.toMatch(/\bnode:|better-sqlite3|#lib\/server/u);
	});
});

describe('gameInputSchema', () => {
	const minimal = { title: 'Azul', locationId: 1 };
	const fails = (value: unknown, field: string) => {
		const result = gameInputSchema.safeParse(value);
		expect(result.success).toBe(false);
		if (!result.success) expect(result.error.issues[0].path[0]).toBe(field);
	};

	it('nimmt Titel und Standort als Mindestangabe und lässt alles andere weg', () => {
		expect(gameInputSchema.parse(minimal)).toEqual(minimal);
	});

	it('kürzt den Titel um Leerraum an den Rändern', () => {
		expect(gameInputSchema.parse({ ...minimal, title: '  Azul \n' }).title).toBe('Azul');
	});

	it('nimmt volle Angaben an', () => {
		const full = {
			title: 'Azul',
			locationId: 3,
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'mittel' as const,
			tags: ['Legespiel'],
			note: 'Mit Erweiterung',
			color: 2,
			playedBefore: null,
			bggId: 230802,
			estimated: ['maxPlayers' as const]
		};
		expect(gameInputSchema.parse(full)).toEqual(full);
	});

	it('lehnt unbekannte Felder ab', () => {
		for (const [key, value] of [['imageId', 'x'], ['id', 4]] as const) {
			const result = gameInputSchema.safeParse({ ...minimal, [key]: value });
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.issues[0]).toMatchObject({ code: 'unrecognized_keys', keys: [key] });
			}
		}
	});

	it('verlangt Titel und Standort', () => {
		fails({ locationId: 1 }, 'title');
		fails({ title: 'Azul' }, 'locationId');
		expect(gameInputSchema.safeParse(null).success).toBe(false);
	});

	it.each([
		['title', ''],
		['title', '   '],
		['title', 'x'.repeat(201)],
		['title', 5],
		['locationId', 0],
		['locationId', 1.5],
		['locationId', '1'],
		['minPlayers', 0],
		['minPlayers', 100],
		['maxPlayers', 2.5],
		['minMinutes', 0],
		['maxMinutes', 6001],
		['complexity', 'extrem'],
		['note', 'x'.repeat(2001)],
		['color', 0],
		['color', 7],
		['playedBefore', 'ja'],
		['bggId', 0],
		['tags', 'Legespiel'],
		['tags', Array.from({ length: 21 }, (_, i) => `t${i}`)],
		['tags', ['x'.repeat(41)]],
		['tags', ['  ']],
		['estimated', ['title']]
	])('lehnt %s = %j ab', (field, value) => {
		fails({ ...minimal, [field]: value }, field);
	});

	it.each([
		['title', 'x'.repeat(200)],
		['minPlayers', 1],
		['maxPlayers', 99],
		['minMinutes', 1],
		['maxMinutes', 6000],
		['note', 'x'.repeat(2000)],
		['color', 6],
		['tags', Array.from({ length: 20 }, () => 'x'.repeat(40))],
		['minPlayers', null],
		['complexity', null],
		['note', null],
		['color', null],
		['bggId', null]
	])('nimmt %s = %j an', (field, value) => {
		expect(gameInputSchema.safeParse({ ...minimal, [field]: value }).success).toBe(true);
	});

	it('lässt doppelte Einträge in estimated weg, bevor die Länge zählt', () => {
		const many = Array.from({ length: 50 }, (_, i) => (i % 2 ? 'tags' : 'minPlayers'));
		expect(gameInputSchema.parse({ ...minimal, estimated: many }).estimated).toEqual(['minPlayers', 'tags']);
		expect(gameInputPatchSchema.parse({ estimated: ['tags', 'tags'] })).toEqual({ estimated: ['tags'] });
	});

	it('prüft die Reihenfolge von Mindest- und Höchstwerten nicht; das ist Sache der Domäne', () => {
		expect(gameInputSchema.safeParse({ ...minimal, minPlayers: 5, maxPlayers: 2 }).success).toBe(true);
	});

	it('trägt deutsche Meldungen', () => {
		const message = (value: unknown) => {
			const result = gameInputSchema.safeParse(value);
			return result.success ? '' : result.error.issues[0].message;
		};
		expect(message({ locationId: 1 })).toBe('Gib einen Titel ein.');
		expect(message({ ...minimal, title: 'x'.repeat(201) })).toBe(
			'Der Titel ist zu lang (höchstens 200 Zeichen).'
		);
		expect(message({ ...minimal, minPlayers: 0 })).toMatch(/1 bis 99/u);
		expect(message({ ...minimal, extra: 1 })).toMatch(/extra/u);
	});
});

describe('gameInputPatchSchema', () => {
	it('macht alle Felder optional und lehnt weiterhin unbekannte ab', () => {
		expect(gameInputPatchSchema.parse({})).toEqual({});
		expect(gameInputPatchSchema.parse({ maxPlayers: 4 })).toEqual({ maxPlayers: 4 });
		expect(gameInputPatchSchema.safeParse({ nope: 1 }).success).toBe(false);
		expect(gameInputPatchSchema.safeParse({ title: '' }).success).toBe(false);
		expect(gameInputPatchSchema.safeParse({ locationId: null }).success).toBe(false);
	});
});

describe('nameSchema', () => {
	it('kürzt und begrenzt auf 1 bis 200 Zeichen', () => {
		expect(nameSchema.parse('  Zuhause ')).toBe('Zuhause');
		expect(nameSchema.safeParse('   ').success).toBe(false);
		expect(nameSchema.safeParse('x'.repeat(201)).success).toBe(false);
		expect(nameSchema.safeParse(4).success).toBe(false);
		expect(nameSchema.safeParse('x'.repeat(200)).success).toBe(true);
	});
});
