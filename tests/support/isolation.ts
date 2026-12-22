// For tests/unit/account-isolation.test.ts: the running app, accounts in it, the calls they can make and a
// picture of everything that belongs to an account. All of it goes through HTTP; only accounts, sessions and
// the first key are written straight to the database, because there is no other way to them without signing in.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { createServer } from 'vite';
import { createKey } from '#lib/server/auth/keys.js';
import { createLink } from '#lib/server/auth/links.js';
import { accountFor, createSession } from '#lib/server/auth/session.js';

export interface App {
	origin: string;
	db: BetterSqlite3.Database;
	dataDir: string;
	stop(): Promise<void>;
}

/** Starts the app (hooks, routes, pages) on a free port, with an empty database. */
export async function startApp(): Promise<App> {
	const root = mkdtempSync(join(tmpdir(), 'boardrobe-isolation-'));
	const dataDir = join(root, 'data');
	const environment: Record<string, string> = {
		ORIGIN: 'http://127.0.0.1',
		DATA_DIR: dataDir,
		BACKUP_DIR: join(root, 'backup'),
		// Nobody listens there: this test never signs in through the provider.
		OIDC_ISSUER: 'http://127.0.0.1:9',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'secret',
		SESSION_SECRET: 'only-for-tests-not-secret-0123456789'
	};
	const before = { ...process.env };
	Object.assign(process.env, environment);
	const server = await createServer({
		configFile: './vite.config.ts',
		logLevel: 'error',
		cacheDir: join(root, 'vite'),
		optimizeDeps: { noDiscovery: true },
		server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null }
	});
	await server.listen();
	const origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
	// The first request opens the database and applies the migrations.
	const health = await fetch(`${origin}/healthz`);
	if (!health.ok) throw new Error(`The app does not start: ${health.status} ${await health.text()}`);
	const db = new BetterSqlite3(join(dataDir, 'app.db'));
	return {
		origin,
		db,
		dataDir,
		async stop() {
			db.close();
			await server.close();
			for (const name of Object.keys(environment)) {
				if (before[name] === undefined) delete process.env[name];
				else process.env[name] = before[name];
			}
			rmSync(root, { recursive: true, force: true });
		}
	};
}

/**
 * Moves all records there are to high ids, each table to a range of its own; what comes later follows on. An id then
 * cannot be mistaken for a count or for the id of another kind of record.
 */
export function spreadIds({ db }: App): void {
	const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").pluck().all() as string[];
	const start = (table: string) => (tables.indexOf(table) + 1) * 1_000_000;
	db.pragma('foreign_keys = OFF');
	db.transaction(() => {
		for (const table of tables) {
			const links = db.pragma(`foreign_key_list(${table})`) as { table: string; from: string }[];
			const moved = links.map(({ table: target, from }) => `${from} = ${from} + ${start(target)}`);
			const columns = db.pragma(`table_info(${table})`) as { name: string }[];
			if (columns.some(({ name }) => name === 'id')) moved.push(`id = id + ${start(table)}`);
			if (moved.length > 0) db.exec(`UPDATE ${table} SET ${moved.join(', ')}`);
		}
	})();
	db.pragma('foreign_keys = ON');
	if ((db.pragma('foreign_key_check') as unknown[]).length > 0) throw new Error('spreadIds broke a link');
}

/** Somebody with an account: signed in to the web interface, with a key for REST and MCP and with a link to the shelf. */
export interface Visitor {
	app: App;
	account: number;
	cookie: string;
	key: string;
	keyId: number;
	/** The secret of a link to the shelf. */
	link: string;
	linkId: number;
}

export function visitor(app: App, name: string, keyName: string): Visitor {
	const owner = accountFor(app.db, 'https://id.test', name);
	const { id, secret } = createKey(app.db, owner, keyName, false);
	const link = createLink(app.db, owner, { note: keyName, shownName: keyName, lifetime: 'none' }, new Date());
	return {
		app,
		account: owner.accountId,
		cookie: `brb_session=${createSession(app.db, owner, new Date())}`,
		key: secret,
		keyId: id,
		link: link.token,
		linkId: link.id
	};
}

export interface Answer {
	/** Did the app do what was asked? */
	ok: boolean;
	status: number;
	/** What two answers are compared by. Points in time are taken out. */
	body: string;
	/** Everything that arrived, headers and the finished page included. */
	all: string;
}

/** One way into the app with everything it is given. `surface` names the way in, as `surfaces` lists it. */
export interface Call {
	surface: string;
	/** Method, address and body, for messages and to see which ids are in it. */
	given: { params: Params; input: unknown };
	send(who: Visitor): Promise<Answer>;
}

export type Id = number | string;
type Params = Record<string, Id>;

/** The address of a route: without the groups in brackets, with the parameters filled in. */
function address(route: string, params: Params = {}): string {
	const path = route
		.split('/')
		.filter((part) => !/^\(.*\)$/.test(part))
		.map((part) =>
			part.replace(/^\[(?:\.\.\.)?(\w+)\]$/, (_, name: string) => {
				if (params[name] === undefined) throw new Error(`${route} needs the parameter ${name}`);
				return String(params[name]);
			})
		)
		.join('/');
	return path || '/';
}

const withoutTimes = (text: string) => text.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, 'TIME');

async function request(who: Visitor, path: string, init: RequestInit = {}) {
	const response = await fetch(`${who.app.origin}${path}`, { redirect: 'manual', ...init });
	const text = await response.text();
	const headers = [...response.headers].map((header) => header.join(': ')).join('\n');
	return { response, text, all: `${headers}\n\n${text}` };
}

export interface HttpInput {
	query?: Record<string, Id | boolean>;
	json?: unknown;
	bytes?: Uint8Array;
}

/** A method of a `+server.ts`: with the key for REST and MCP, with the session everywhere else. */
export function http(method: string, route: string, params: Params = {}, input: HttpInput = {}): Call {
	return {
		surface: `${method} ${route}`,
		given: { params, input },
		async send(who) {
			const { query = {}, json, bytes } = input;
			const search = new URLSearchParams(Object.entries(query).map(([name, value]) => [name, String(value)]));
			const withKey = /^\/(api|mcp)(\/|$)/.test(route);
			const { response, text, all } = await request(who, `${address(route, params)}?${search}`, {
				method,
				headers: {
					...(withKey ? { authorization: `Bearer ${who.key}` } : { cookie: who.cookie, origin: who.app.origin }),
					accept: 'application/json',
					...(method === 'GET' ? {} : { 'content-type': bytes ? 'application/octet-stream' : 'application/json' })
				},
				body: bytes ? (bytes as BodyInit) : json === undefined ? undefined : JSON.stringify(json)
			});
			return { ok: response.status < 400, status: response.status, body: withoutTimes(text), all };
		}
	};
}

/** A method under `/api/v1`. */
export const rest = (method: string, route: string, params: Params = {}, json?: unknown, query?: HttpInput['query']): Call =>
	http(method, `/api/v1${route}`, params, { json, query });

/** A page: its data (of all its `load` functions, also those of its layouts) and the finished HTML. */
export function page(route: string, params: Params = {}, query: Record<string, Id> = {}): Call {
	return {
		surface: `page ${route}`,
		given: { params, input: query },
		async send(who) {
			const path = address(route, params);
			const search = new URLSearchParams(Object.entries(query).map(([name, value]) => [name, String(value)]));
			const headers = { cookie: who.cookie };
			const data = await request(who, `${path}/__data.json?${search}`, { headers });
			const html = await request(who, `${path}?${search}`, { headers });
			return {
				ok: html.response.status < 400,
				status: html.response.status,
				body: withoutTimes(data.text),
				all: `${data.all}\n${html.all}`
			};
		}
	};
}

export type Form = Record<string, Id | Id[]>;

/** A form action, sent as the app sends it in the background. */
export function action(route: string, name: string, params: Params = {}, form: Form = {}): Call {
	return {
		surface: `action ${route} ?/${name}`,
		given: { params, input: form },
		async send(who) {
			const body = new URLSearchParams();
			for (const [field, values] of Object.entries(form)) {
				for (const value of [values].flat()) body.append(field, String(value));
			}
			const { response, text, all } = await request(
				who,
				`${address(route, params)}${name === 'default' ? '' : `?/${name}`}`,
				{
					method: 'POST',
					headers: {
						cookie: who.cookie,
						origin: who.app.origin,
						accept: 'application/json',
						'x-sveltekit-action': 'true'
					},
					body
				}
			);
			// The status of an action is in its answer; the one of the response is 200 for most of them.
			const result = JSON.parse(text) as { type: string; status?: number };
			return {
				ok: result.type === 'success' || result.type === 'redirect',
				status: result.status ?? response.status,
				body: withoutTimes(text),
				all
			};
		}
	};
}

async function protocol(who: Visitor, method: string, params: object) {
	const { response, text, all } = await request(who, '/mcp', {
		method: 'POST',
		headers: {
			authorization: `Bearer ${who.key}`,
			accept: 'application/json, text/event-stream',
			'content-type': 'application/json'
		},
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
	});
	return { status: response.status, text, all, message: JSON.parse(text) };
}

/** A tool of the MCP server. */
export function tool(name: string, args: Record<string, unknown> = {}): Call {
	return {
		surface: `tool ${name}`,
		given: { params: {}, input: args },
		async send(who) {
			const { status, text, all, message } = await protocol(who, 'tools/call', { name, arguments: args });
			return { ok: message.result !== undefined && !message.result.isError, status, body: withoutTimes(text), all };
		}
	};
}

interface JsonSchema {
	properties?: Record<string, JsonSchema>;
	[key: string]: unknown;
}

interface Tool {
	name: string;
	inputSchema: JsonSchema;
	annotations?: { readOnlyHint?: boolean };
}

/** What the MCP server offers: the kinds of things (`tools` and so on) and the tools with their input. */
export async function offered(who: Visitor): Promise<{ kinds: string[]; tools: Tool[] }> {
	const hello = await protocol(who, 'initialize', {
		protocolVersion: '2025-06-18',
		capabilities: {},
		clientInfo: { name: 'test', version: '1' }
	});
	const list = await protocol(who, 'tools/list', {});
	return { kinds: Object.keys(hello.message.result.capabilities), tools: list.message.result.tools };
}

/** Names of all inputs that hold ids of records, at any depth. `requestId` is chosen by the caller and names none. */
export function idFields(schema: unknown): string[] {
	if (typeof schema !== 'object' || schema === null) return [];
	const own = Object.keys((schema as JsonSchema).properties ?? {}).filter(
		(name) => /^ids?$|Ids?$/.test(name) && name !== 'requestId'
	);
	return [...new Set([...own, ...Object.values(schema).flatMap(idFields)])];
}

/**
 * All rows that belong to the account or refer to anything of it, by table, and its files. Which rows these
 * are follows from the foreign keys, so a new table is included by itself. A row of somebody else that points to
 * a record of this account counts too: such a link must not come about.
 */
export function belongings(app: App, account: number, except: string[] = []): Record<string, string[]> {
	const tables = app.db
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
		.pluck()
		.all() as string[];
	const content = tables.map((table) => ({
		table,
		links: app.db.pragma(`foreign_key_list(${table})`) as { table: string; from: string; to: string | null }[],
		rows: app.db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]
	}));
	const found = new Map(tables.map((table) => [table, new Set<Record<string, unknown>>()]));
	const refers = (row: Record<string, unknown>, link: (typeof content)[number]['links'][number]) =>
		row[link.from] !== null && [...found.get(link.table)!].some((other) => other[link.to ?? 'id'] === row[link.from]);
	for (let growing = true; growing; ) {
		growing = false;
		for (const { table, links, rows } of content) {
			const mine = found.get(table)!;
			for (const row of rows) {
				if (mine.has(row)) continue;
				if (table === 'accounts' ? row.id === account : links.some((link) => refers(row, link))) {
					mine.add(row);
					growing = true;
				}
			}
		}
	}
	const result = Object.fromEntries(
		[...found].map(([table, rows]) => [
			table,
			[...rows].map((row) => JSON.stringify(row, (name, value) => (except.includes(name) ? undefined : value))).sort()
		])
	);
	return { ...result, files: files(join(app.dataDir, 'images', String(account))) };
}

function files(folder: string): string[] {
	try {
		return readdirSync(folder)
			.sort()
			.map((name) => `${name} ${readFileSync(join(folder, name)).toString('base64')}`);
	} catch {
		return [];
	}
}
