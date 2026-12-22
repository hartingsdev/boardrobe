// Helpers of the browser tests for REST and MCP: create keys, call the API, create test data. The tests
// talk to the running app only over HTTP; only accounts and keys are written straight to the database,
// because there is no API for them (yet).
import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { BrowserContext } from '@playwright/test';
import { createKey } from '../../src/lib/server/auth/keys';
import { createLink } from '../../src/lib/server/auth/links';
import { accountFor, createSession } from '../../src/lib/server/auth/session';
import { app, provider } from './ports';

export { app, provider };

export function withDb<T>(use: (db: Database.Database) => T): T {
	const db = new Database('.e2e-data/data/app.db');
	try {
		return use(db);
	} finally {
		db.close();
	}
}

/**
 * A key for this user's account (created if necessary). Every test process has accounts of its own: after
 * a failure Playwright starts a new process, which creates its test data again, and that must not clash
 * with the data of the old one.
 */
export const keyFor = (user: string, readOnly = false): string =>
	withDb((db) =>
		createKey(db, accountFor(db, provider, `${user}-${process.pid}`), 'Browser test', readOnly).secret
	);

/** The path of a link to the shelf of this user; made at `now`, so that it can already be over. */
export const linkFor = (
	user: string,
	{ note = '', shownName = '', lifetime = '30', now = new Date() }: { note?: string; shownName?: string; lifetime?: string; now?: Date } = {}
): string =>
	withDb((db) => `/s/${createLink(db, accountFor(db, provider, `${user}-${process.pid}`), { note, shownName, lifetime }, now).token}`);

/** Signs the browser in as this user without going through the sign-in service; the same account as `keyFor`. */
export async function signInAs(context: BrowserContext, user: string): Promise<void> {
	const value = withDb((db) =>
		createSession(db, accountFor(db, provider, `${user}-${process.pid}`), new Date())
	);
	await context.addCookies([{ name: 'brb_session', value, url: app, httpOnly: true, sameSite: 'Lax' }]);
}

export interface Reply {
	status: number;
	headers: Headers;
	body: any;
}

/** Calls `/api/v1`. With a body or a method other than GET, `content-type: application/json` is sent along. */
export async function rest(
	token: string | null,
	method: string,
	path: string,
	body?: unknown,
	headers: Record<string, string> = {}
): Promise<Reply> {
	const response = await fetch(`${app}/api/v1${path}`, {
		method,
		headers: {
			...(token === null ? {} : { authorization: `Bearer ${token}` }),
			...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
			...headers
		},
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	const text = await response.text();
	return {
		status: response.status,
		headers: response.headers,
		body: text === '' ? null : JSON.parse(text)
	};
}

/** Like `rest`, but expects an answer with this status and returns only the content. */
export async function restOk(
	token: string,
	method: string,
	path: string,
	body?: unknown,
	status = 200
) {
	const reply = await rest(token, method, path, body);
	if (reply.status !== status) {
		throw new Error(`${method} ${path}: ${reply.status} instead of ${status}: ${JSON.stringify(reply.body)}`);
	}
	return reply.body;
}

let counter = 0;
/**
 * A name that exists only once in this test run. All test processes share one database, and each of them counts
 * from the start, also the one Playwright starts after a failure: hence the number of the process.
 */
export const unique = (prefix: string): string => `${prefix} ${process.pid}-${++counter}`;

/**
 * A user for `beforeAll`, a different one on every call: Playwright can run `beforeAll` several times in
 * the same process, and then the account's test data already exists.
 */
export const freshUser = (prefix: string): string => unique(prefix).replace(' ', '-');

/** Creates a location and returns its id. */
export async function newLocation(token: string, name = unique('Place')): Promise<number> {
	return (await restOk(token, 'POST', '/locations', { name }, 201)).id;
}

/** Creates a game (with all details from `extra`) and returns it. */
export async function newGame(token: string, locationId: number, extra: Record<string, unknown> = {}) {
	return restOk(token, 'POST', '/games', { title: unique('Game'), locationId, ...extra }, 201);
}

/** Connects over MCP like an AI program; `close` ends the connection. */
export async function connect(token: string): Promise<Client> {
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL('/mcp', app), {
			requestInit: { headers: { authorization: `Bearer ${token}` } }
		})
	);
	return client;
}
