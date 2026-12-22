// Every SQL statement on data of an account names the account itself, instead of relying on a check before it.
//
// The rule wants, in each part of a UNION, a condition `account_id = ?` after WHERE or ON that no OR or NOT around it
// weakens. It refuses what would need a closer look: outer joins, tables joined with a comma, comments, several
// statements in one, changing `account_id`, replacing or changing rows on a conflict, and SQL that is not written as
// text where it is prepared or run.
//
// It reads text and does not understand SQL. What it cannot find:
// - a condition on only one of several joined tables or subqueries
// - a condition with the account of somebody else as its value, or on the wrong table of a join
// - an id of somebody else that is stored as a value (`location_id = ?`); `requireLocation` and its like check those
// - what is put in at run time (`{…}` below), such as an OR in the filters of `searchGames` or a column in a SET
// - statements on `accounts` itself, whose `id` is the account
// - a method called by a name known only at run time (`db[name](…)`)
// tests/unit/account-isolation.test.ts looks from outside, by calling everything with two accounts.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import { testDb } from '../support/db';

/** Statements that are meant to work without an account, by file and full text, with the reason. */
const EXCEPTIONS: Record<string, string> = {
	'lib/server/auth/keys.ts: SELECT id, account_id, read_only, expires_on, key_hash = @hash AS current FROM api_keys WHERE key_hash = @hash OR previous_hash = @hash':
		'finds out whose key it is',
	'lib/server/auth/links.ts: SELECT account_id, shown_name AS shownName, expires_on AS expiresOn FROM share_links WHERE token = ?':
		'finds out whose shelf a link opens',
	'lib/server/auth/links.ts: DELETE FROM share_links WHERE expires_on < ?': 'clears expired links of everybody',
	'lib/server/auth/session.ts: SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?':
		'finds out whose session it is',
	'lib/server/auth/session.ts: DELETE FROM sessions WHERE token_hash = ?': 'whoever has the token may end the session',
	'lib/server/auth/session.ts: DELETE FROM sessions WHERE expires_at <= ?': 'clears expired sessions of everybody',
	'lib/server/backup.ts: DELETE FROM sessions': 'a backup contains no sessions',
	'lib/server/images.ts: SELECT COUNT(*) FROM games': 'clearing up at start-up asks whether there are any games at all'
};
/** SQL that is not text at the place where it is prepared or run, by file and code, with the reason. */
const ELSEWHERE: Record<string, string> = {
	'lib/server/db.ts: db.exec(migration.sql)': 'the migrations change the data of everybody'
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

interface Statement {
	/** The code of the call. */
	code: string;
	/** `null` if the SQL is not written there as text. */
	sql: string | null;
}

/**
 * Every use of `prepare` and `exec` in the source, except `exec` of a regular expression. Constants of the same file
 * are filled in; what is only known at run time becomes `{…}`.
 */
function statements(file: string, source: string): Statement[] {
	const { program, errors } = parseSync(file, source);
	if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
	const constants = new Map<string, Node | null>();
	const calls = new Map<Node, Node>();
	const uses: Node[] = [];
	const visit = (value: unknown): void => {
		if (typeof value !== 'object' || value === null) return;
		const node = value as Node;
		if (node.type === 'VariableDeclaration') {
			for (const { id, init } of node.declarations as { id: { name?: string }; init: Node | null }[]) {
				// A name used twice could mean either; only a constant keeps its text.
				if (id.name) constants.set(id.name, node.kind === 'const' && !constants.has(id.name) ? init : null);
			}
		}
		if (node.type === 'CallExpression') calls.set(node.callee as Node, node);
		const key = (node.type === 'MemberExpression' ? node.property : node.type === 'Property' ? node.key : null) as {
			name?: string;
			value?: unknown;
		} | null;
		if (key && ['prepare', 'exec'].includes(String(key.name ?? key.value))) uses.push(node);
		for (const child of Object.values(node)) visit(child);
	};
	visit(program);
	const textOf = (node: Node | null | undefined): string | null => {
		if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
		if (node?.type === 'Identifier') return textOf(constants.get(node.name as string));
		if (node?.type !== 'TemplateLiteral') return null;
		const parts = node.expressions as Node[];
		return (node.quasis as { value: { cooked: string } }[])
			.map(({ value }, index) => value.cooked + (index < parts.length ? (textOf(parts[index]) ?? '{…}') : ''))
			.join('');
	};
	const isPattern = (node: Node | null | undefined): boolean =>
		node?.type === 'Identifier' ? isPattern(constants.get(node.name as string)) : node?.type === 'Literal' && 'regex' in node;
	return uses
		.filter((use) => !isPattern(use.object as Node | undefined))
		.map((use) => {
			// Without a call right there (`bind`, taken out of the object, handed on) nobody knows what is run.
			const call = calls.get(use);
			const { start, end } = call ?? use;
			return {
				code: source.slice(start, end),
				sql: (call && textOf((call.arguments as Node[])[0])?.replace(/\s+/g, ' ').trim()) ?? null
			};
		});
}

const owned = ownedTables();
/** The name of such a table, or one known only at run time, which counts as such a table. */
const OWNED = new RegExp(`\\b(?:${[...owned].join('|')})\\b|\\{…\\}`, 'i');

/** The text without everything in brackets. */
function outside(sql: string): string {
	for (let before = ''; before !== sql; ) {
		before = sql;
		sql = sql.replace(/\([^()]*\)/g, ' ');
	}
	return sql;
}

/** Does a condition on the account hold for the whole text? Looks at the brackets around it from the inside out. */
function guarded(sql: string): boolean {
	return [...sql.matchAll(/\baccount_id = [?@]/gi)].some(({ index }) => {
		let [before, after] = [sql.slice(0, index), sql.slice(index)];
		for (let innermost = true; ; innermost = false) {
			// What is left of the brackets that are closed again; an open one belongs to the next step.
			const [left, right] = [outside(before), outside(after)];
			const [open, close] = [left.lastIndexOf('('), right.indexOf(')')];
			const near = left.slice(open + 1);
			const level = `${near} ${close < 0 ? right : right.slice(0, close)}`;
			if (/\bOR\b/i.test(level.replace(/\b(UPDATE|INSERT) OR IGNORE\b/i, ''))) return false;
			if (/\bNOT(?: IN| EXISTS)? *$/i.test(near)) return false;
			if (innermost && !/\b(?:WHERE|ON)\b/i.test(near)) return false;
			if (open < 0 || close < 0) return true;
			[before, after] = [left.slice(0, open), right.slice(close + 1)];
		}
	});
}

/** Does the statement touch data of an account without certainly keeping to one? */
function unguarded(statement: string): boolean {
	// Names can be in quotes, and text in the statement is not part of it.
	const sql = statement.replace(/["`[\]]/g, '').replace(/'[^']*'/g, "''");
	if (!OWNED.test(sql)) return false;
	if (/--|\/\*|;./.test(sql)) return true;
	if (/\b(?:LEFT|RIGHT|FULL)\b[\w ]*\bJOIN\b|\bFROM [\w.]+(?: (?:AS )?\w+)? ?,/i.test(sql)) return true;
	if (/\bREPLACE INTO\b|\bOR REPLACE\b|\bDO UPDATE\b/i.test(sql)) return true;
	if (/^UPDATE\b.*? SET\b(?:(?! WHERE\b).)*\baccount_id\b/i.test(outside(sql))) return true;
	// A new row says whose it is; a row made from others takes that from them and needs the condition.
	if (/^INSERT [^(]*\([^)]*\baccount_id\b[^)]*\) VALUES\b/i.test(sql)) return false;
	return !sql.split(/\b(?:UNION(?: ALL)?|INTERSECT|EXCEPT)\b/i).every(guarded);
}

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
	.filter((name) => name.endsWith('.ts'))
	.flatMap((file) => statements(file, readFileSync(src + file, 'utf8')).map((statement) => ({ file, ...statement })));

describe('SQL on data of an account', () => {
	it('is found: tables with an account and those that refer to them', () => {
		expect([...owned]).toEqual(expect.arrayContaining(['games', 'plays', 'api_keys', 'play_guests', 'game_tags', 'play_expansions']));
		expect(owned).not.toContain('accounts');
		expect(found.length).toBeGreaterThan(70);
	});

	it('is written where it is prepared or run, so that it can be checked', () => {
		const hidden = found.filter(({ sql }) => sql === null).map(({ file, code }) => `${file}: ${code}`);
		expect(hidden.sort()).toEqual(Object.keys(ELSEWHERE).sort());
	});

	it('names the account in every statement', () => {
		const wrong = found.filter(({ sql }) => sql !== null && unguarded(sql)).map(({ file, sql }) => `${file}: ${sql}`);
		// Both ways: an exception nobody needs any more has to go.
		expect([...new Set(wrong)].sort()).toEqual(Object.keys(EXCEPTIONS).sort());
	});
});

describe('the rule itself', () => {
	const check = (source: string) => statements('a.ts', source).map(({ sql }) => (sql === null ? null : unguarded(sql)));

	it.each([
		'UPDATE games SET note = ? WHERE id = ?',
		'DELETE FROM play_guests WHERE id = ?',
		'INSERT INTO play_guests (play_id, name) VALUES (?, ?)',
		'INSERT INTO play_guests (play_id, name) SELECT id, ? FROM plays WHERE id = ?',
		'DELETE FROM {…} WHERE id = ?',
		'UPDATE OR IGNORE {…} SET x = ?',
		'SELECT 1 FROM plays p JOIN games g ON g.account_id = p.account_id WHERE p.id = ?',
		// OR and NOT
		'SELECT 1 FROM games WHERE account_id = ? OR id = ?',
		'SELECT 1 FROM games WHERE (account_id = ?) OR id = ?',
		'SELECT 1 FROM games WHERE (id = ? OR account_id = ?) AND title = ?',
		'DELETE FROM play_guests WHERE id = ? or play_id IN (SELECT id FROM plays WHERE account_id = ?)',
		'DELETE FROM play_guests WHERE play_id NOT IN (SELECT id FROM plays WHERE account_id = ?)',
		'SELECT 1 FROM games WHERE NOT account_id = ?',
		// Not a condition
		'SELECT account_id = ? FROM games',
		'UPDATE games SET account_id = ? WHERE id = ?',
		'UPDATE games SET note = ?, account_id = ? WHERE id = ? AND account_id = ?',
		'SELECT 1 FROM games WHERE id = ? -- AND account_id = ?',
		"SELECT 1 FROM games WHERE title = 'WHERE account_id = ?'",
		// Conflicts
		'INSERT OR REPLACE INTO tags (id, account_id, name) VALUES (?, ?, ?)',
		'REPLACE INTO tags (id, account_id, name) VALUES (?, ?, ?)',
		'INSERT INTO tags (id, account_id, name) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name',
		// Spelling
		'delete from games where id = ?',
		'DELETE FROM "games" WHERE id = ?',
		'DELETE FROM [games] WHERE id = ?',
		'DELETE FROM main.games WHERE id = ?',
		// Several tables, parts or statements
		'SELECT 1 FROM accounts, games WHERE games.id = ?',
		'SELECT 1 FROM plays p, games g WHERE p.account_id = ?',
		'SELECT 1 FROM games g LEFT JOIN plays p ON p.account_id = ?',
		'SELECT id FROM games WHERE account_id = ? UNION SELECT id FROM plays',
		'DELETE FROM tags WHERE account_id = ?; DELETE FROM games'
	])('finds %s', (sql) => {
		expect(unguarded(sql)).toBe(true);
	});

	it.each([
		'UPDATE games SET note = ? WHERE id = ? AND account_id = ?',
		'update games set note = ? where id = ? and account_id = ?',
		'INSERT INTO tags (account_id, name) VALUES (?, ?)',
		'SELECT main_location_id FROM accounts WHERE id = ?',
		'SELECT 1 FROM games g WHERE g.account_id = ? AND (g.id = ? OR g.title = ?)',
		'DELETE FROM play_guests WHERE play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)',
		'SELECT id FROM games WHERE account_id = ? UNION ALL SELECT id FROM plays WHERE account_id = ?'
	])('accepts %s', (sql) => {
		expect(unguarded(sql)).toBe(false);
	});

	it('fills in constants of the file, also in the middle', () => {
		expect(check("const S = 'SELECT 1 FROM plays p'; db.prepare(`${S} WHERE p.id = ?`)")).toEqual([true]);
		const mine = "const mine = 'play_id IN (SELECT id FROM plays WHERE account_id = ?)';";
		expect(check(`${mine} db.prepare(\`DELETE FROM play_guests WHERE \${mine}\`)`)).toEqual([false]);
		// Two of the same name: it is not certain which one is meant.
		expect(check(`${mine} { const mine = '1'; db.prepare(\`DELETE FROM play_guests WHERE \${mine}\`) }`)).toEqual([true]);
	});

	it.each(["db.exec('DELETE FROM games')", "db['prepare']('DELETE FROM games')", "db?.prepare('DELETE FROM games')"])(
		'reads %s like any other',
		(source) => {
			expect(check(source)).toEqual([true]);
		}
	);

	it.each([
		'const run = (sql: string) => db.prepare(sql);',
		"db.prepare('DELETE FROM ' + table)",
		'let sql = "SELECT 1"; db.prepare(sql)',
		'const run = db.prepare.bind(db);',
		'const { prepare } = db;',
		"db.prepare.call(db, 'DELETE FROM games')"
	])('reports SQL it cannot read: %s', (source) => {
		expect(check(source)).toEqual([null]);
	});

	it('leaves regular expressions alone', () => {
		expect(check("const NAME = /a/; /a/.exec('b'); NAME.exec('b');")).toEqual([]);
	});
});
