import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	cutText,
	gameInputPatchSchema,
	gameInputSchema,
	importRowSchema,
	nameSchema,
	playInputPatchSchema,
	playInputSchema,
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

describe('cutText', () => {
	it('lässt Text bis zur Grenze unverändert und kürzt darüber', () => {
		expect(cutText('Azul', 4)).toBe('Azul');
		expect(cutText('Azulus', 4)).toBe('Azul');
		expect(cutText('', 4)).toBe('');
	});

	it('zerreißt kein Zeichen aus zwei Einheiten, auch nicht an der Grenze', () => {
		expect(cutText('ab😀cd', 3)).toBe('ab');
		expect(cutText('ab😀cd', 4)).toBe('ab😀');
		expect(cutText('😀😀', 3)).toBe('😀');
		expect(cutText('ab😀cd', 3).isWellFormed()).toBe(true);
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
			color: 8,
			motif: 'kessel' as const,
			playedBefore: null,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers' as const, 'bestPlayers' as const]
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
		['color', 9],
		['motif', 'drache'],
		['motif', ''],
		['motif', 3],
		['estimated', ['motif']],
		['playedBefore', 'ja'],
		['bestPlayers', [0]],
		['bestPlayers', [100]],
		['bestPlayers', [2.5]],
		['bestPlayers', ['3']],
		['bestPlayers', 3],
		['bestPlayers', null],
		['bestPlayers', Array.from({ length: 21 }, (_, i) => i + 1)],
		['poorPlayers', [-1]],
		['poorPlayers', [1, 100]],
		['poorPlayers', 'viele'],
		['poorPlayers', null],
		['poorPlayers', Array.from({ length: 21 }, (_, i) => i + 1)],
		['tags', 'Legespiel'],
		['tags', Array.from({ length: 21 }, (_, i) => `t${i}`)],
		['tags', ['x'.repeat(41)]],
		['tags', ['  ']],
		['tags', ['Legespiel, Familie']],
		['tags', ['Legespiel', 'a,b']],
		['tags', ['Legespiel,Familie']],
		['estimated', ['title']],
		['estimated', ['bestPlayer']]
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
		['color', 8],
		['motif', 'zug'],
		['motif', null],
		['tags', Array.from({ length: 20 }, () => 'x'.repeat(40))],
		['minPlayers', null],
		['complexity', null],
		['note', null],
		['color', null],
		['bestPlayers', []],
		['bestPlayers', [1, 99]],
		['bestPlayers', Array.from({ length: 20 }, (_, i) => i + 1)],
		['poorPlayers', []],
		['poorPlayers', [8]],
		['poorPlayers', Array.from({ length: 20 }, (_, i) => i + 80)]
	])('nimmt %s = %j an', (field, value) => {
		expect(gameInputSchema.safeParse({ ...minimal, [field]: value }).success).toBe(true);
	});

	it('lehnt ein Schlagwort mit Komma mit einer Meldung ab, die den Ausweg nennt, und nimmt es auch im Patch und im Import nicht an', () => {
		const message = 'Ein Schlagwort darf kein Komma enthalten. Gib mehrere Schlagwörter als eigene Einträge der Liste an.';
		for (const result of [
			gameInputSchema.safeParse({ ...minimal, tags: ['Legespiel, Familie'] }),
			gameInputPatchSchema.safeParse({ tags: ['Legespiel, Familie'] }),
			importRowSchema.safeParse({ title: 'Azul', location: 'Zuhause', tags: ['Legespiel, Familie'] })
		]) {
			expect(result.success).toBe(false);
			expect(result.error?.issues[0].message).toBe(message);
		}
		// Getrennte Schlagwörter und ein Schlagwort mit anderen Satzzeichen gehen.
		expect(gameInputSchema.parse({ ...minimal, tags: ['Legespiel', 'Familie; Kinder'] }).tags).toEqual([
			'Legespiel',
			'Familie; Kinder'
		]);
	});

	it('begrenzt die rohe Liste estimated auf 50 Einträge', () => {
		const entries = (n: number) => Array.from({ length: n }, () => 'tags');
		expect(gameInputSchema.safeParse({ ...minimal, estimated: entries(50) }).success).toBe(true);
		fails({ ...minimal, estimated: entries(51) }, 'estimated');
		expect(gameInputPatchSchema.safeParse({ estimated: entries(51) }).success).toBe(false);
	});

	it('lässt doppelte Einträge in estimated weg, bevor die Länge zählt', () => {
		const many = Array.from({ length: 50 }, (_, i) => (i % 2 ? 'tags' : 'minPlayers'));
		expect(gameInputSchema.parse({ ...minimal, estimated: many }).estimated).toEqual(['minPlayers', 'tags']);
		expect(gameInputPatchSchema.parse({ estimated: ['tags', 'tags'] })).toEqual({ estimated: ['tags'] });
	});

	it('ordnet die Listen der empfohlenen Spielerzahl aufsteigend und lässt Doppelte weg', () => {
		expect(gameInputSchema.parse({ ...minimal, bestPlayers: [4, 3, 4], poorPlayers: [10, 2, 10, 2] })).toEqual({
			...minimal,
			bestPlayers: [3, 4],
			poorPlayers: [2, 10]
		});
		expect(gameInputPatchSchema.parse({ bestPlayers: [5, 1, 5] })).toEqual({ bestPlayers: [1, 5] });
		expect(importRowSchema.parse({ title: 'Azul', location: 'Regal', poorPlayers: [3, 2] }).poorPlayers).toEqual([2, 3]);
	});

	it('zählt bei den Listen die Einträge der Eingabe: höchstens 20', () => {
		const twentyOne = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
		fails({ ...minimal, bestPlayers: twentyOne }, 'bestPlayers');
		expect(gameInputPatchSchema.safeParse({ poorPlayers: twentyOne }).success).toBe(false);
	});

	it('prüft die Reihenfolge von Mindest- und Höchstwerten nicht; das ist Sache der Domäne', () => {
		expect(gameInputSchema.safeParse({ ...minimal, minPlayers: 5, maxPlayers: 2 }).success).toBe(true);
	});

	it('prüft nicht, ob eine Zahl in beiden Listen steht oder außerhalb der Grenzen liegt; das ist Sache der Domäne', () => {
		const result = gameInputSchema.parse({ ...minimal, maxPlayers: 4, bestPlayers: [3, 7], poorPlayers: [3] });
		expect(result).toMatchObject({ bestPlayers: [3, 7], poorPlayers: [3] });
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
		expect(message({ ...minimal, bestPlayers: [0] })).toMatch(/1 bis 99/u);
		expect(message({ ...minimal, bestPlayers: 3 })).toBe('Die Personenzahlen müssen eine Liste sein.');
		expect(message({ ...minimal, poorPlayers: Array.from({ length: 21 }, (_, i) => i + 1) })).toBe(
			'Es sind höchstens 20 Personenzahlen möglich.'
		);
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

describe('playInputSchema', () => {
	const minimal = { gameId: 1 };
	const fails = (value: unknown, field: string) => {
		const result = playInputSchema.safeParse(value);
		expect(result.success).toBe(false);
		if (!result.success) {
			const issue = result.error.issues[0];
			expect(issue.code === 'unrecognized_keys' ? issue.keys[0] : issue.path[0]).toBe(field);
		}
	};

	it('nimmt das Spiel als Mindestangabe', () => {
		expect(playInputSchema.parse(minimal)).toEqual(minimal);
	});

	it('nimmt volle Angaben an', () => {
		const full = {
			gameId: 3,
			playedOn: '2026-02-28',
			locationId: null,
			playerIds: [1, 2],
			newPlayers: ['Zoë'],
			note: 'Knapp',
			requestId: 'abcdefgh'
		};
		expect(playInputSchema.parse(full)).toEqual(full);
	});

	it('kürzt neue Mitspieler um Leerraum', () => {
		expect(playInputSchema.parse({ ...minimal, newPlayers: ['  Anna '] }).newPlayers).toEqual(['Anna']);
	});

	it('lehnt unbekannte Felder ab', () => {
		fails({ ...minimal, locationName: 'Keller' }, 'locationName');
		fails({ ...minimal, id: 4 }, 'id');
	});

	it('verlangt das Spiel', () => {
		fails({}, 'gameId');
		expect(playInputSchema.safeParse(null).success).toBe(false);
	});

	it.each([
		['gameId', 0],
		['gameId', 1.5],
		['gameId', '1'],
		['playedOn', '2026-02-30'],
		['playedOn', '2026-13-01'],
		['playedOn', '2026-00-10'],
		['playedOn', '2026-01-00'],
		['playedOn', '2025-02-29'],
		['playedOn', '2026-1-5'],
		['playedOn', '05.01.2026'],
		['playedOn', '2026-01-05T10:00:00Z'],
		['playedOn', ' 2026-01-05'],
		['playedOn', 20260105],
		['locationId', 0],
		['locationId', 'Keller'],
		['playerIds', 1],
		['playerIds', ['1']],
		['playerIds', [0]],
		['playerIds', Array.from({ length: 51 }, (_, i) => i + 1)],
		['newPlayers', 'Anna'],
		['newPlayers', ['']],
		['newPlayers', ['x'.repeat(201)]],
		['newPlayers', Array.from({ length: 51 }, (_, i) => `P${i}`)],
		['note', 'x'.repeat(2001)],
		['note', 5],
		['requestId', 'kurz'],
		['requestId', 'x'.repeat(101)],
		['requestId', 12345678]
	])('lehnt %s = %j ab', (field, value) => {
		fails({ ...minimal, [field]: value }, field);
	});

	it.each([
		['playedOn', '2024-02-29'],
		['playedOn', '2026-12-31'],
		['locationId', null],
		['playerIds', []],
		['playerIds', Array.from({ length: 50 }, (_, i) => i + 1)],
		['newPlayers', Array.from({ length: 50 }, (_, i) => `P${i}`)],
		['note', 'x'.repeat(2000)],
		['note', null],
		['requestId', 'x'.repeat(8)],
		['requestId', 'x'.repeat(100)]
	])('nimmt %s = %j an', (field, value) => {
		expect(playInputSchema.safeParse({ ...minimal, [field]: value }).success).toBe(true);
	});

	it('trägt deutsche Meldungen', () => {
		const message = (value: unknown) => {
			const result = playInputSchema.safeParse(value);
			return result.success ? '' : result.error.issues[0].message;
		};
		expect(message({})).toBe('Wähle ein Spiel.');
		expect(message({ ...minimal, playedOn: '2026-02-30' })).toMatch(/JJJJ-MM-TT/u);
		expect(message({ ...minimal, note: 'x'.repeat(2001) })).toBe(
			'Die Notiz ist zu lang (höchstens 2000 Zeichen).'
		);
		expect(message({ ...minimal, requestId: 'kurz' })).toMatch(/8 bis 100/u);
		expect(message({ ...minimal, extra: 1 })).toMatch(/extra/u);
	});
});

describe('playInputPatchSchema', () => {
	it('macht alle Felder optional, lehnt unbekannte ab und kennt keine requestId', () => {
		expect(playInputPatchSchema.parse({})).toEqual({});
		expect(playInputPatchSchema.parse({ note: null })).toEqual({ note: null });
		expect(playInputPatchSchema.parse({ playedOn: '2026-01-05' })).toEqual({ playedOn: '2026-01-05' });
		expect(playInputPatchSchema.safeParse({ nope: 1 }).success).toBe(false);
		expect(playInputPatchSchema.safeParse({ gameId: 0 }).success).toBe(false);
		expect(playInputPatchSchema.safeParse({ requestId: 'abcdefgh' }).success).toBe(false);
	});
});

describe('importRowSchema', () => {
	const minimal = { title: 'Azul', location: 'Zuhause' };

	it('nimmt wie ein Spiel alle Angaben, aber den Standort als Namen', () => {
		expect(importRowSchema.parse(minimal)).toEqual(minimal);
		expect(importRowSchema.parse({ title: ' Azul ', location: ' Keller ', minPlayers: 2 })).toEqual({
			title: 'Azul',
			location: 'Keller',
			minPlayers: 2
		});
	});

	it('verlangt Titel und Standort und kennt keine locationId', () => {
		expect(importRowSchema.safeParse({ title: 'Azul' }).success).toBe(false);
		expect(importRowSchema.safeParse({ location: 'Zuhause' }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, location: '  ' }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, location: 3 }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, locationId: 3 }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, nope: 1 }).success).toBe(false);
	});

	it('hat dieselben Grenzen wie das Spiel', () => {
		for (const extra of [{ minPlayers: 0 }, { title: 'x'.repeat(201) }, { estimated: ['title'] }]) {
			expect(importRowSchema.safeParse({ ...minimal, ...extra }).success).toBe(false);
		}
		expect(importRowSchema.safeParse({ ...minimal, location: 'x'.repeat(201) }).success).toBe(false);
	});
});
