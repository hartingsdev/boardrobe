// Every SQL statement on data of an account names the account itself, instead of relying on a check before it.
//
// What this finds: a statement without any condition on `account_id`. What it cannot find:
// - a condition on only one of several joined tables, or in only one part of a UNION or a subquery
// - a condition with the account of somebody else as its value
// - an id of somebody else that is stored as a value (`location_id = ?`); `requireLocation` and its like check those
// - statements on `accounts` itself, whose `id` is the account
// tests/unit/account-isolation.test.ts covers these from outside, by calling everything with two accounts.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import { testDb } from '../support/db';

/** Statements that are meant to work without an account, by file and beginning, with the reason. */
const EXCEPTIONS: Record<string, string> = {
	'lib/server/auth/keys.ts: SELECT id, account_id, read_only, expires_on, key_hash = @hash AS current FROM api_keys':
		'finds out whose key it is',
	'lib/server/auth/session.ts: SELECT account_id FROM sessions WHERE token_hash = ?': 'finds out whose session it is',
	'lib/server/auth/session.ts: DELETE FROM sessions WHERE token_hash = ?': 'whoever has the token may end the session',
	'lib/server/auth/session.ts: DELETE FROM sessions WHERE expires_at <= ?': 'clears expired sessions of everybody',
	'lib/server/backup.ts: DELETE FROM sessions': 'a backup contains no sessions',
	'lib/server/images.ts: SELECT COUNT(*) FROM games': 'clearing up at start-up asks whether there are any games at all'
};

type Node = { type: string; start: number; end: number; [key: string]: unknown };

/** All tables that belong to an account, directly or through another table. */
function ownedTables(): Set<string> {
	const { db } = testDb();
	const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all() as string[];
	const owned = new Set<string>();
	for (let before = -1; before < owned.size; ) {
		before = owned.size;
		for (const table of tables) {
			const links = db.pragma(`foreign_key_list(${table})`) as { table: string }[];
			if (table !== 'accounts' && links.some((link) => link.table === 'accounts' || owned.has(link.table))) owned.add(table);
		}
	}
	return owned;
}

/**
 * The text of every `….prepare(…)` in the source. Constants of the same file are filled in; what is only known at
 * run time becomes `{…}`. `null` if the argument is not written there as text at all.
 */
function statements(file: string, source: string): (string | null)[] {
	const { program, errors } = parseSync(file, source);
	if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
	const constants = new Map<string, Node>();
	const calls: Node[] = [];
	const visit = (value: unknown): void => {
		if (typeof value !== 'object' || value === null) return;
		const node = value as Node;
		if (node.type === 'VariableDeclarator' && node.init) constants.set((node.id as { name: string }).name, node.init as Node);
		if (node.type === 'CallExpression') {
			const callee = node.callee as Node;
			if (callee.type === 'MemberExpression' && (callee.property as { name?: string }).name === 'prepare') {
				calls.push((node.arguments as Node[])[0]);
			}
		}
		for (const child of Object.values(node)) visit(child);
	};
	visit(program);
	const textOf = (node: Node): string | null => {
		if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
		if (node.type === 'Identifier') {
			const init = constants.get(node.name as string);
			return init ? textOf(init) : null;
		}
		if (node.type !== 'TemplateLiteral') return null;
		const parts = node.expressions as Node[];
		return (node.quasis as { value: { cooked: string } }[])
			.map(({ value }, index) => value.cooked + (index < parts.length ? (textOf(parts[index]) ?? '{…}') : ''))
			.join('');
	};
	return calls.map((node) => textOf(node)?.replace(/\s+/g, ' ').trim() ?? null);
}

const owned = ownedTables();

/** Does the statement touch data of an account without saying of which? A table known only at run time counts as such data. */
function unguarded(sql: string): boolean {
	const tables = [...sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE(?: OR [A-Z]+)?) (\w+|\{…\})/g)].map(([, table]) => table);
	if (!tables.some((table) => table === '{…}' || owned.has(table))) return false;
	// A new row says whose it is; a row made from others takes that from them and needs the condition.
	if (/^INSERT [^(]*\([^)]*\baccount_id\b[^)]*\) VALUES\b/.test(sql)) return false;
	return !/\baccount_id = [?@]/.test(sql);
}

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
	.filter((name) => name.endsWith('.ts'))
	.flatMap((file) => statements(file, readFileSync(src + file, 'utf8')).map((sql) => ({ file, sql })));

describe('SQL on data of an account', () => {
	it('is found: tables with an account and those that refer to them', () => {
		expect([...owned]).toEqual(expect.arrayContaining(['games', 'plays', 'api_keys', 'play_guests', 'game_tags', 'play_expansions']));
		expect(owned).not.toContain('accounts');
		expect(found.length).toBeGreaterThan(70);
	});

	it('is written where it is prepared, so that it can be checked', () => {
		expect(found.filter(({ sql }) => sql === null)).toEqual([]);
	});

	it('names the account in every statement', () => {
		const wrong = found.filter(({ sql }) => sql !== null && unguarded(sql)).map(({ file, sql }) => `${file}: ${sql}`);
		const allowed = Object.keys(EXCEPTIONS);
		expect(wrong.filter((entry) => !allowed.some((start) => entry.startsWith(start)))).toEqual([]);
		// An exception nobody needs any more has to go.
		expect(allowed.filter((start) => !wrong.some((entry) => entry.startsWith(start)))).toEqual([]);
	});
});

describe('the rule itself', () => {
	const check = (source: string) => statements('a.ts', source).map((sql) => (sql === null ? null : unguarded(sql)));

	it.each([
		"db.prepare('UPDATE games SET note = ? WHERE id = ?')",
		"db.prepare('DELETE FROM play_guests WHERE id = ?')",
		"db.prepare('INSERT INTO play_guests (play_id, name) VALUES (?, ?)')",
		"db.prepare('INSERT INTO play_guests (play_id, name) SELECT id, ? FROM plays WHERE id = ?')",
		'db.prepare(`DELETE FROM ${kind.table} WHERE id = ?`)',
		'db.prepare(`UPDATE OR IGNORE ${kind.links} SET x = ?`)',
		"const S = 'SELECT 1 FROM plays p JOIN games g ON g.account_id = p.account_id'; db.prepare(`${S} WHERE p.id = ?`)"
	])('finds %s', (source) => {
		expect(check(source)).toEqual([true]);
	});

	it.each([
		"db.prepare('UPDATE games SET note = ? WHERE id = ? AND account_id = ?')",
		"db.prepare('INSERT INTO tags (account_id, name) VALUES (?, ?)')",
		"db.prepare('SELECT main_location_id FROM accounts WHERE id = ?')",
		"const mine = 'play_id IN (SELECT id FROM plays WHERE account_id = ?)'; db.prepare(`DELETE FROM play_guests WHERE ${mine}`)"
	])('accepts %s', (source) => {
		expect(check(source)).toEqual([false]);
	});

	it('reports a statement that comes from somewhere else', () => {
		expect(check('const run = (sql: string) => db.prepare(sql);')).toEqual([null]);
	});
});
