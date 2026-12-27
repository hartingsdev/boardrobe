import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import type { Database } from '#lib/server/db.js';
import { createKey, listKeys, revokeKey } from '#lib/server/auth/keys.js';
import { createLink, deleteLink, listLinks, listLinksWithToken } from '#lib/server/auth/links.js';
import { createSession } from '#lib/server/auth/session.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { createGame, deleteGame, getGame, searchGames, updateGame } from '#lib/server/domain/games.js';
import { allPlayers, createPlayer } from '#lib/server/domain/players.js';
import { createPlay, listPlays } from '#lib/server/domain/plays.js';
import { sharedGames } from '#lib/server/domain/shared-games.js';
import { statistics } from '#lib/server/domain/stats.js';
import { readImage, readSharedImage, removeImage, type ImageConfig } from '#lib/server/images.js';
import { accountOf, ownerOf, readerOf, sharedAccountOf, type GrantedReader, type Owner } from '#lib/server/scope.js';
import { testDb } from '../support/db';

// The types are the guard: `refused` below is checked by `npm run check`, not when the tests run. The tests cover what
// the types leave open. Neither finds a reader handed on without its type being named: through `unknown`, a type
// parameter, or a type derived from a function (`Parameters<…>`).

/** Never called. Each line has to be a type error; if one no longer is, `npm run check` reports the comment above it. */
export function refused(db: Database, config: ImageConfig, owner: Owner, reader: GrantedReader): void {
	const now = new Date();
	// Changes
	// @ts-expect-error
	createGame(db, reader, { title: 'Azul', locationId: 1 });
	// @ts-expect-error
	updateGame(db, reader, 1, { note: 'x' });
	// @ts-expect-error
	deleteGame(db, config, reader, 1);
	// @ts-expect-error
	void removeImage(db, config, reader, 1);
	// @ts-expect-error
	createPlayer(db, reader, 'Anna');
	// @ts-expect-error
	createPlay(db, reader, { gameId: 1 }, now);
	// Games with their notes, diary, statistics, people, export
	// @ts-expect-error
	getGame(db, reader, 1);
	// @ts-expect-error
	searchGames(db, reader, {});
	// @ts-expect-error
	listPlays(db, reader, {});
	// @ts-expect-error
	statistics(db, reader, '2026-12-22');
	// @ts-expect-error
	allPlayers(db, reader);
	// @ts-expect-error
	exportAccount(db, reader);
	// Keys and sessions
	// @ts-expect-error
	createKey(db, reader, 'Key', true);
	// @ts-expect-error
	listKeys(db, reader);
	// @ts-expect-error
	revokeKey(db, reader, 1);
	// @ts-expect-error
	createSession(db, reader, now);

	// Links: whoever got one can neither see the others nor make any
	// @ts-expect-error
	createLink(db, reader, { note: '', shownName: '', lifetime: '7' }, now);
	// @ts-expect-error
	listLinks(db, reader, now);
	// @ts-expect-error
	listLinksWithToken(db, reader, now);
	// @ts-expect-error
	deleteLink(db, reader, 1);
	// @ts-expect-error
	void readImage(db, config, reader, 1, 'small');
	// What is meant for them has a way of its own, so an owner does not get in there either.
	// @ts-expect-error
	sharedGames(db, owner);
	// @ts-expect-error
	void readSharedImage(db, config, owner, 'x');
	// @ts-expect-error
	accountOf(reader);
	// @ts-expect-error
	sharedAccountOf(owner);
	// @ts-expect-error
	sharedAccountOf({ ...reader });
	// @ts-expect-error
	sharedGames(db, { right: 'reader', accountId: 1 });

	// Neither a number nor an object from a request is an owner.
	// @ts-expect-error
	getGame(db, 1, 1);
	// @ts-expect-error
	getGame(db, { right: 'owner', accountId: 1 }, 1);
	const parsed = { right: 'owner' as const, accountId: 1 };
	// @ts-expect-error
	getGame(db, parsed, 1);
	// Nor is a copy with another account, or a reader who calls themselves an owner.
	// @ts-expect-error
	getGame(db, { ...owner, accountId: 2 }, 1);
	// @ts-expect-error
	getGame(db, { ...owner }, 1);
	// @ts-expect-error
	getGame(db, { ...reader, right: 'owner' }, 1);
	// @ts-expect-error
	const promoted: Owner = reader;
	// @ts-expect-error
	const demoted: GrantedReader = owner;
	void [promoted, demoted];
}

/** Never called: a function that says so accepts both. */
export function accepted(owner: Owner, reader: GrantedReader): void {
	const shared = (viewer: Owner | GrantedReader) => viewer.accountId;
	shared(owner);
	shared(reader);
}

/**
 * Every declaration in src/ that mentions `GrantedReader`, or a type that does, as “file: name”. A new
 * one has to be added here. Before you do, make sure that it gives the reader nothing private: no notes, plays,
 * people, statistics or keys.
 */
const FOR_READERS: string[] = [
	// Hands on what `readerForLink` made, after asking whether the account may still be used.
	'lib/server/auth/confirm.ts: openShelf',
	// The one place that makes them, and what it returns.
	'lib/server/auth/links.ts: SharedShelf',
	'lib/server/auth/links.ts: readerForLink',
	// The games on the shelf, with a list of columns of their own.
	'lib/server/domain/shared-games.ts: sharedGames',
	// The small pictures of these games.
	'lib/server/images.ts: readSharedImage'
];

type Node = { type: string; [key: string]: unknown };
interface Source {
	file: string;
	text: string;
}

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const sources: Source[] = readdirSync(src, { recursive: true, encoding: 'utf8' })
	.filter((file) => /\.(?:ts|svelte)$/.test(file))
	.map((file) => ({ file, text: readFileSync(src + file, 'utf8') }));
const withoutScope = sources.filter(({ file }) => file !== 'lib/server/scope.ts');
const containing = (pattern: RegExp) => sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file).sort();

/** All nodes of the tree, the outer ones first. */
function nodes(value: unknown): Node[] {
	if (typeof value !== 'object' || value === null) return [];
	const inner = Object.values(value).flatMap(nodes);
	return typeof (value as Node).type === 'string' ? [value as Node, ...inner] : inner;
}

function parse({ file, text }: Source): Node[] {
	const { program, errors } = parseSync(file, text);
	if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
	return program.body as unknown as Node[];
}

const nameOf = (node: unknown) => (node as { name?: string } | null | undefined)?.name;

/** The top-level declarations that mention `GrantedReader`, directly or through a type that does. */
function forReaders(files: Source[]): string[] {
	const statements = files
		.filter(({ file }) => file.endsWith('.ts'))
		.flatMap((source) => parse(source).map((statement) => ({ file: source.file, statement })));
	const names = new Set(['GrantedReader']);
	const found = new Set<string>();
	for (let before = -1; before < names.size; ) {
		before = names.size;
		for (const { file, statement } of statements) {
			const inside = nodes(statement);
			// Importing under the same name is harmless; what the file does with it is found on its own.
			const mentions = inside.some((node) =>
				node.type === 'ImportSpecifier'
					? names.has(nameOf(node.imported) ?? '') && nameOf(node.imported) !== nameOf(node.local)
					: statement.type !== 'ImportDeclaration' && node.type === 'Identifier' && names.has(node.name as string)
			);
			if (!mentions) continue;
			const declared = (statement.declaration as Node | null | undefined) ?? statement;
			const name = nameOf(declared.id) ?? nameOf((declared.declarations as Node[] | undefined)?.[0].id);
			found.add(`${file}: ${name ?? statement.type}`);
			if (name && /^(?:TS(?:TypeAlias|Interface)|Class)Declaration$/.test(declared.type)) names.add(name);
		}
	}
	return [...found].sort();
}

const usesAny = (source: Source) => parse(source).some((statement) => nodes(statement).some(({ type }) => type === 'TSAnyKeyword'));

describe('the scope of a call', () => {
	it('names the account and the right', () => {
		expect(ownerOf(7)).toMatchObject({ right: 'owner', accountId: 7 });
		expect(accountOf(ownerOf(7))).toBe(7);
	});

	it('cannot be made from parsed data or a copy, even past the compiler', () => {
		const owner = ownerOf(7);
		const forged: unknown[] = [
			JSON.parse('{"right":"owner","accountId":7}'),
			{ ...owner, accountId: 8 },
			Object.assign({}, owner, { accountId: 8 }),
			structuredClone(owner)
		];
		for (const value of forged) expect(() => accountOf(value as Owner)).toThrow(TypeError);
		expect(() => Object.assign(owner, { accountId: 8 })).toThrow(TypeError);
		const { db, a } = testDb();
		expect(() => searchGames(db, { ...a } as unknown as Owner, {})).toThrow(TypeError);
	});

	it('of a reader is just as hard to forge, and neither passes for the other', () => {
		const reader = readerOf(7);
		expect(reader).toMatchObject({ right: 'reader', accountId: 7 });
		expect(sharedAccountOf(reader)).toBe(7);
		const forged: unknown[] = [
			7,
			undefined,
			JSON.parse('{"right":"reader","accountId":7}'),
			{ ...reader, accountId: 8 },
			Object.assign(Object.create(Object.getPrototypeOf(reader)), { right: 'reader', accountId: 8 }),
			structuredClone(reader),
			ownerOf(7)
		];
		for (const value of forged) expect(() => sharedAccountOf(value as GrantedReader)).toThrow(TypeError);
		expect(() => Object.assign(reader, { accountId: 8 })).toThrow(TypeError);
		expect(() => accountOf(reader as unknown as Owner)).toThrow(TypeError);
		const { db, a } = testDb();
		expect(() => searchGames(db, readerOf(a.accountId) as unknown as Owner, {})).toThrow(TypeError);
		expect(() => sharedGames(db, a as unknown as GrantedReader)).toThrow(TypeError);
	});

	it('is created only where a session, a key or a token has been checked', () => {
		expect(containing(/\bownerOf\b/)).toEqual([
			'lib/server/auth/keys.ts',
			'lib/server/auth/session.ts',
			'lib/server/scope.ts'
		]);
		// Beside the check of token and end, and nowhere else.
		expect(containing(/\breaderOf\b/)).toEqual(['lib/server/auth/links.ts', 'lib/server/scope.ts']);
		expect(containing(/\bas (?:unknown as )?(?:Owner|GrantedReader)\b/)).toEqual([]);
	});

	it('is never replaced by a plain number', () => {
		expect(containing(/\baccountId\??: number\b/)).toEqual(['lib/server/scope.ts']);
	});

	it('is read only through accountOf, which checks it', () => {
		expect(containing(/\.accountId\b|\{[^{}]*\baccountId\b[^{}]*\} = /)).toEqual(['lib/server/scope.ts']);
	});
});

describe('granted readers', () => {
	it('are mentioned only where the list says so', () => {
		expect(forReaders(withoutScope)).toEqual(FOR_READERS);
		expect(sources.filter(({ file, text }) => file.endsWith('.svelte') && text.includes('GrantedReader'))).toEqual([]);
	});

	it('cannot slip through a parameter of type any: the server code has none', () => {
		expect(sources.filter(({ file }) => /^lib\/server\/.*\.ts$/.test(file)).filter(usesAny).map(({ file }) => file)).toEqual([]);
		expect(usesAny({ file: 'a.ts', text: 'export function read(viewer: any) {}' })).toBe(true);
	});

	it.each([
		['export function share(db: Db, viewer: Owner | GrantedReader) {}', ['share']],
		['export function share(ctx: { viewer: Owner | GrantedReader }) {}', ['share']],
		['export const share = (viewer: GrantedReader) => 1;', ['share']],
		['type Viewer = Owner | GrantedReader; function share(viewer: Viewer) {}', ['Viewer', 'share']],
		['interface Context { viewer: GrantedReader } const share = (context: Context) => 1;', ['Context', 'share']],
		["import type { GrantedReader as Guest } from '#lib/server/scope.js';", ['ImportDeclaration']],
		["export type { GrantedReader } from '#lib/server/scope.js';", ['ExportNamedDeclaration']],
		["export function share(viewer: import('#lib/server/scope.js').GrantedReader) {}", ['share']],
		["import type { GrantedReader } from '#lib/server/scope.js';", []]
	])('are found in %s', (text, expected) => {
		expect(forReaders([{ file: 'a.ts', text }])).toEqual(expected.map((name) => `a.ts: ${name}`));
	});

	it('are found through a type from another file', () => {
		const files = [
			{ file: 'a.ts', text: 'export type Viewer = GrantedReader;' },
			{ file: 'b.ts', text: "import type { Viewer } from './a.js'; export function share(viewer: Viewer) {}" }
		];
		expect(forReaders(files)).toEqual(['a.ts: Viewer', 'b.ts: share']);
	});
});
