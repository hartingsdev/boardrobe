import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gameInputPatchSchema, gameInputSchema, importRowSchema, nameSchema, playInputPatchSchema, playInputSchema } from '#lib/shared/schemas.js';
import { cutText, textKey } from '#lib/shared/types.js';

describe('textKey', () => {
	it('collapses whitespace, trims and lower-cases', () => {
		expect(textKey('  FLÜGEL  schlag ')).toBe('flügel schlag');
	});

	it('normalises Unicode (NFKC), so that names that look the same become the same', () => {
		expect(textKey('U\u0308bung')).toBe(textKey('\u00dcbung'));
		expect(textKey('ﬁsch')).toBe('fisch');
		expect(textKey('Haus\u00a0\u00a0Garten')).toBe('haus garten');
	});

	it('treats tabs and line breaks like spaces', () => {
		expect(textKey('Siedler\tvon\nCatan')).toBe('siedler von catan');
	});
});

// The stored keys (`name_key`, `title_key`) come from this function. Whitespace, normalisation and lower case follow
// the Unicode tables of Node. If a line fails after an update of Node, the stored keys no longer match new ones:
// then they need a migration, not a changed expectation.
describe('textKey over tricky characters', () => {
	it.each([
		['sharp s stays, the capital one becomes the small one', 'Straße STRASSE GROẞ', 'straße strasse groß'],
		['Turkish letters, by the rules of English', 'İI ı', 'i\u0307i ı'],
		['Greek with sigma at the end of the word', 'ΣΊΣΥΦΟΣ', 'σίσυφος'],
		['Cyrillic', 'ЙОЖ', 'йож'],
		['ligatures', 'ﬁ ĳ Ǆ', 'fi ij dž'],
		['digits above and in circles, fractions', 'x² ① ½', 'x2 1 1⁄2'],
		['full-width letters and digits', 'Ａｚｕｌ　１２', 'azul 12'],
		['half-width katakana', 'ｶﾞﾝﾀﾞﾑ', 'ガンダム'],
		['Ångström sign and Kelvin sign', '\u212b \u212a', 'å k'],
		['trademark and ellipsis', 'Azul™ …', 'azultm ...'],
		['spaces of all kinds', 'a\u00a0b\u2003c\u202fd\u3000e\u2028f\ufeffg', 'a b c d e f g'],
		['zero-width characters stay', 'a\u200bb\u200dc\u2060d\u00ade', 'a\u200bb\u200dc\u2060d\u00ade'],
		['the Mongolian separator is no space', 'a\u180eb', 'a\u180eb'],
		['order of several accents', 'q\u0307\u0323', 'q\u0323\u0307'],
		['Hangul from its parts', '\u1112\u1161\u11ab', '한'],
		['emoji with skin colour and joiner', '👩🏽‍🚀 A', '👩🏽‍🚀 a'],
		['quotes and dashes keep their form', '“A”–‘B’—C', '“a”–‘b’—c'],
		['a lone half of a pair', 'A\ud83d', 'a\ud83d'],
		['capitals outside the first plane', '𐐀', '𐐨'],
		['mathematical letters', '𝐀𝓑', 'ab']
	])('%s', (_what, text, key) => {
		expect(textKey(text)).toBe(key);
		expect(textKey(key)).toBe(key);
	});
});

describe('names that nobody can see', () => {
	const invisible = ['\u200b', '\u200b\u200d\u2060', ' \u00ad ', '\ufeff\u200e', '\u3164', '\u2800', '\u180e', '\u0000'];
	const row = { title: 'Azul', location: 'Home' };
	const play = { gameId: 1 };

	it.each(invisible.map((name) => [JSON.stringify(name).replace(/[^ -~]/gu, (c) => `U+${c.codePointAt(0)!.toString(16)}`), name]))(
		'are rejected like empty ones: %s',
		(_code, name) => {
			const empty = nameSchema.safeParse('');
			const result = nameSchema.safeParse(name);
			expect(result.error?.issues[0].message).toBe(empty.error?.issues[0].message);
			expect(result.success).toBe(false);
			for (const wrong of [{ title: name }, { categories: [name] }, { tags: [name] }, { newExplainers: [name] }]) {
				expect(gameInputPatchSchema.safeParse(wrong).success, Object.keys(wrong)[0]).toBe(false);
			}
			expect(importRowSchema.safeParse(row).success).toBe(true);
			expect(importRowSchema.safeParse({ ...row, location: name }).success).toBe(false);
			for (const wrong of [{ newPlayers: [name] }, { guests: [name] }, { locationName: name }]) {
				expect(playInputSchema.safeParse({ ...play, ...wrong }).success, Object.keys(wrong)[0]).toBe(false);
			}
		}
	);

	it('but such characters are fine inside a name that can be seen', () => {
		for (const name of ['👩🏽‍🚀', 'می‌خواهم', 'Jo\u00adnas', '7', '…', '한']) expect(nameSchema.parse(name)).toBe(name);
	});
});

describe('cutText', () => {
	it('leaves text up to the limit unchanged and cuts above it', () => {
		expect(cutText('Azul', 4)).toBe('Azul');
		expect(cutText('Azulus', 4)).toBe('Azul');
		expect(cutText('', 4)).toBe('');
	});

	it('does not tear apart a character made of two units, not even at the limit', () => {
		expect(cutText('ab😀cd', 3)).toBe('ab');
		expect(cutText('ab😀cd', 4)).toBe('ab😀');
		expect(cutText('😀😀', 3)).toBe('😀');
		expect(cutText('ab😀cd', 3).isWellFormed()).toBe(true);
	});
});

describe('types.ts in the browser', () => {
	it('imports nothing from the server', () => {
		const source = readFileSync(new URL('../../src/lib/shared/types.ts', import.meta.url), 'utf8');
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

	it('accepts title and location as the minimum and leaves out everything else', () => {
		expect(gameInputSchema.parse(minimal)).toEqual(minimal);
	});

	it('trims whitespace at the ends of the title', () => {
		expect(gameInputSchema.parse({ ...minimal, title: '  Azul \n' }).title).toBe('Azul');
	});

	it('accepts full details', () => {
		const full = {
			title: 'Azul',
			locationId: 3,
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'medium' as const,
			categories: ['Tile-laying'],
			note: 'With expansion',
			color: 8,
			motif: 'cauldron' as const,
			playedBefore: null,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers' as const, 'bestPlayers' as const]
		};
		expect(gameInputSchema.parse(full)).toEqual(full);
	});

	it('rejects unknown fields', () => {
		for (const [key, value] of [['imageId', 'x'], ['id', 4]] as const) {
			const result = gameInputSchema.safeParse({ ...minimal, [key]: value });
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.issues[0]).toMatchObject({ code: 'unrecognized_keys', keys: [key] });
			}
		}
	});

	it('requires a title; that there is a location is checked by the domain, because there are two ways to give it', () => {
		fails({ locationId: 1 }, 'title');
		fails({ title: 'Azul', locationIds: [] }, 'locationIds');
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
		['minPlayers', 1000],
		['maxPlayers', 2.5],
		['minMinutes', 0],
		['maxMinutes', 6001],
		['complexity', 'extreme'],
		['note', 'x'.repeat(2001)],
		['color', 0],
		['color', 9],
		['motif', 'dragon'],
		['motif', ''],
		['motif', 3],
		['estimated', ['motif']],
		['playedBefore', 'yes'],
		['bestPlayers', [0]],
		['bestPlayers', [1000]],
		['bestPlayers', [2.5]],
		['bestPlayers', ['3']],
		['bestPlayers', 3],
		['bestPlayers', null],
		['bestPlayers', Array.from({ length: 21 }, (_, i) => i + 1)],
		['poorPlayers', [-1]],
		['poorPlayers', [1, 1000]],
		['poorPlayers', 'many'],
		['poorPlayers', null],
		['poorPlayers', Array.from({ length: 21 }, (_, i) => i + 1)],
		['categories', 'Tile-laying'],
		['categories', Array.from({ length: 21 }, (_, i) => `t${i}`)],
		['categories', ['x'.repeat(41)]],
		['categories', ['  ']],
		['categories', ['Tile-laying, Family']],
		['categories', ['Tile-laying', 'a,b']],
		['categories', ['Tile-laying,Family']],
		['estimated', ['title']],
		['estimated', ['bestPlayer']]
	])('rejects %s = %j', (field, value) => {
		fails({ ...minimal, [field]: value }, field);
	});

	it.each([
		['title', 'x'.repeat(200)],
		['minPlayers', 1],
		['maxPlayers', 100],
		['maxPlayers', 999],
		['minMinutes', 1],
		['maxMinutes', 6000],
		['note', 'x'.repeat(2000)],
		['color', 8],
		['motif', 'train'],
		['motif', null],
		['categories', Array.from({ length: 20 }, () => 'x'.repeat(40))],
		['minPlayers', null],
		['complexity', null],
		['note', null],
		['color', null],
		['bestPlayers', []],
		['bestPlayers', [1, 100, 999]],
		['bestPlayers', Array.from({ length: 20 }, (_, i) => i + 1)],
		['poorPlayers', []],
		['poorPlayers', [8]],
		['poorPlayers', Array.from({ length: 20 }, (_, i) => i + 80)]
	])('accepts %s = %j', (field, value) => {
		expect(gameInputSchema.safeParse({ ...minimal, [field]: value }).success).toBe(true);
	});

	it('rejects a category with a comma with a message that names the way out, and does not accept it in a patch or an import either', () => {
		const message = 'A category can’t contain a comma. Give several categories as separate entries of the list.';
		for (const result of [
			gameInputSchema.safeParse({ ...minimal, categories: ['Tile-laying, Family'] }),
			gameInputPatchSchema.safeParse({ categories: ['Tile-laying, Family'] }),
			importRowSchema.safeParse({ title: 'Azul', location: 'Home', categories: ['Tile-laying, Family'] })
		]) {
			expect(result.success).toBe(false);
			expect(result.error?.issues[0].message).toBe(message);
		}
		// Separate categories and a category with other punctuation are fine.
		expect(gameInputSchema.parse({ ...minimal, categories: ['Tile-laying', 'Family; children'] }).categories).toEqual([
			'Tile-laying',
			'Family; children'
		]);
	});

	it('limits the raw list estimated to 50 entries', () => {
		const entries = (n: number) => Array.from({ length: n }, () => 'categories');
		expect(gameInputSchema.safeParse({ ...minimal, estimated: entries(50) }).success).toBe(true);
		fails({ ...minimal, estimated: entries(51) }, 'estimated');
		expect(gameInputPatchSchema.safeParse({ estimated: entries(51) }).success).toBe(false);
	});

	it('drops duplicate entries in estimated before the length counts', () => {
		const many = Array.from({ length: 50 }, (_, i) => (i % 2 ? 'categories' : 'minPlayers'));
		expect(gameInputSchema.parse({ ...minimal, estimated: many }).estimated).toEqual(['minPlayers', 'categories']);
		expect(gameInputPatchSchema.parse({ estimated: ['categories', 'categories'] })).toEqual({ estimated: ['categories'] });
	});

	it('sorts the lists of recommended player counts ascending and drops duplicates', () => {
		expect(gameInputSchema.parse({ ...minimal, bestPlayers: [4, 3, 4], poorPlayers: [10, 2, 10, 2] })).toEqual({
			...minimal,
			bestPlayers: [3, 4],
			poorPlayers: [2, 10]
		});
		expect(gameInputPatchSchema.parse({ bestPlayers: [5, 1, 5] })).toEqual({ bestPlayers: [1, 5] });
		expect(importRowSchema.parse({ title: 'Azul', location: 'Shelf', poorPlayers: [3, 2] }).poorPlayers).toEqual([2, 3]);
	});

	it('counts the entries of the input for the lists: at most 20', () => {
		const twentyOne = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
		fails({ ...minimal, bestPlayers: twentyOne }, 'bestPlayers');
		expect(gameInputPatchSchema.safeParse({ poorPlayers: twentyOne }).success).toBe(false);
	});

	it('does not check the order of minimum and maximum values; that is up to the domain', () => {
		expect(gameInputSchema.safeParse({ ...minimal, minPlayers: 5, maxPlayers: 2 }).success).toBe(true);
	});

	it('does not check whether a number is in both lists or outside the limits; that is up to the domain', () => {
		const result = gameInputSchema.parse({ ...minimal, maxPlayers: 4, bestPlayers: [3, 7], poorPlayers: [3] });
		expect(result).toMatchObject({ bestPlayers: [3, 7], poorPlayers: [3] });
	});

	it('carries readable messages', () => {
		const message = (value: unknown) => {
			const result = gameInputSchema.safeParse(value);
			return result.success ? '' : result.error.issues[0].message;
		};
		expect(message({ locationId: 1 })).toBe('Enter a title.');
		expect(message({ ...minimal, title: 'x'.repeat(201) })).toBe(
			'The title is too long (at most 200 characters).'
		);
		expect(message({ ...minimal, minPlayers: 0 })).toMatch(/1 to 999\./u);
		expect(message({ ...minimal, bestPlayers: [0] })).toMatch(/1 to 999\./u);
		expect(message({ ...minimal, bestPlayers: 3 })).toBe('The player counts must be a list.');
		expect(message({ ...minimal, poorPlayers: Array.from({ length: 21 }, (_, i) => i + 1) })).toBe(
			'You can give at most 20 player counts.'
		);
		expect(message({ ...minimal, extra: 1 })).toMatch(/extra/u);
	});
});

describe('gameInputPatchSchema', () => {
	it('makes all fields optional and still rejects unknown ones', () => {
		expect(gameInputPatchSchema.parse({})).toEqual({});
		expect(gameInputPatchSchema.parse({ maxPlayers: 4 })).toEqual({ maxPlayers: 4 });
		expect(gameInputPatchSchema.safeParse({ nope: 1 }).success).toBe(false);
		expect(gameInputPatchSchema.safeParse({ title: '' }).success).toBe(false);
		expect(gameInputPatchSchema.safeParse({ locationId: null }).success).toBe(false);
	});
});

describe('nameSchema', () => {
	it('trims and limits to 1 to 200 characters', () => {
		expect(nameSchema.parse('  Home ')).toBe('Home');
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

	it('accepts the game as the minimum', () => {
		expect(playInputSchema.parse(minimal)).toEqual(minimal);
	});

	it('accepts full details', () => {
		const full = {
			gameId: 3,
			playedOn: '2026-02-28',
			locationId: null,
			playerIds: [1, 2],
			newPlayers: ['Zoë'],
			note: 'Close',
			requestId: 'abcdefgh'
		};
		expect(playInputSchema.parse(full)).toEqual(full);
	});

	it('trims whitespace around new players', () => {
		expect(playInputSchema.parse({ ...minimal, newPlayers: ['  Anna '] }).newPlayers).toEqual(['Anna']);
	});

	it('rejects unknown fields', () => {
		fails({ ...minimal, place: 'Cellar' }, 'place');
		fails({ ...minimal, id: 4 }, 'id');
	});

	it('requires the game', () => {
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
		['locationId', 'Cellar'],
		['playerIds', 1],
		['playerIds', ['1']],
		['playerIds', [0]],
		['guests', 'Anna'],
		['guests', ['']],
		['guests', [null]],
		['newPlayers', 'Anna'],
		['newPlayers', ['']],
		['newPlayers', ['x'.repeat(201)]],
		['note', 'x'.repeat(2001)],
		['note', 5],
		['requestId', 'short'],
		['requestId', 'x'.repeat(101)],
		['requestId', 12345678]
	])('rejects %s = %j', (field, value) => {
		fails({ ...minimal, [field]: value }, field);
	});

	it.each([
		['playedOn', '2024-02-29'],
		['playedOn', '2026-12-31'],
		['locationId', null],
		['playerIds', []],
		['note', 'x'.repeat(2000)],
		['note', null],
		['requestId', 'x'.repeat(8)],
		['requestId', 'x'.repeat(100)]
	])('accepts %s = %j', (field, value) => {
		expect(playInputSchema.safeParse({ ...minimal, [field]: value }).success).toBe(true);
	});

	it('carries readable messages', () => {
		const message = (value: unknown) => {
			const result = playInputSchema.safeParse(value);
			return result.success ? '' : result.error.issues[0].message;
		};
		expect(message({})).toBe('Choose a game.');
		expect(message({ ...minimal, playedOn: '2026-02-30' })).toMatch(/YYYY-MM-DD/u);
		expect(message({ ...minimal, note: 'x'.repeat(2001) })).toBe(
			'The note is too long (at most 2000 characters).'
		);
		expect(message({ ...minimal, requestId: 'short' })).toMatch(/8 to 100/u);
		expect(message({ ...minimal, extra: 1 })).toMatch(/extra/u);
	});
});

describe('the number of people in a play', () => {
	it.each([
		['playerIds', (i: number) => i + 1],
		['newPlayers', (i: number) => `P${i}`],
		['guests', (i: number) => `G${i}`],
		['winners', (i: number) => `W${i}`]
	])('allows 999 entries in %s, not 1000', (field, entry) => {
		const parse = (length: number) => playInputSchema.safeParse({ gameId: 1, [field]: Array.from({ length }, (_, i) => entry(i)) });
		expect(parse(999).success).toBe(true);
		expect(parse(1000).error?.issues[0]).toMatchObject({ path: [field], message: 'A play can have at most 999 players.' });
	});
});

describe('playInputPatchSchema', () => {
	it('makes all fields optional, rejects unknown ones and knows no requestId', () => {
		expect(playInputPatchSchema.parse({})).toEqual({});
		expect(playInputPatchSchema.parse({ note: null })).toEqual({ note: null });
		expect(playInputPatchSchema.parse({ playedOn: '2026-01-05' })).toEqual({ playedOn: '2026-01-05' });
		expect(playInputPatchSchema.safeParse({ nope: 1 }).success).toBe(false);
		expect(playInputPatchSchema.safeParse({ gameId: 0 }).success).toBe(false);
		expect(playInputPatchSchema.safeParse({ requestId: 'abcdefgh' }).success).toBe(false);
	});
});

describe('importRowSchema', () => {
	const minimal = { title: 'Azul', location: 'Home' };

	it('accepts all details like a game, but the location as a name', () => {
		expect(importRowSchema.parse(minimal)).toEqual(minimal);
		expect(importRowSchema.parse({ title: ' Azul ', location: ' Cellar ', minPlayers: 2 })).toEqual({
			title: 'Azul',
			location: 'Cellar',
			minPlayers: 2
		});
	});

	it('requires title and location and knows no locationId', () => {
		expect(importRowSchema.safeParse({ title: 'Azul' }).success).toBe(false);
		expect(importRowSchema.safeParse({ location: 'Home' }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, location: '  ' }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, location: 3 }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, locationId: 3 }).success).toBe(false);
		expect(importRowSchema.safeParse({ ...minimal, nope: 1 }).success).toBe(false);
	});

	it('has the same limits as the game', () => {
		for (const extra of [{ minPlayers: 0 }, { title: 'x'.repeat(201) }, { estimated: ['title'] }]) {
			expect(importRowSchema.safeParse({ ...minimal, ...extra }).success).toBe(false);
		}
		expect(importRowSchema.safeParse({ ...minimal, location: 'x'.repeat(201) }).success).toBe(false);
	});
});
