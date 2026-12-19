// Hilfen der Browsertests für REST und MCP: Schlüssel anlegen, die Schnittstelle aufrufen, Testdaten
// anlegen. Die Tests sprechen die laufende App nur über HTTP an; allein Konten und Schlüssel
// schreiben sie direkt in die Datenbank, weil es dafür (noch) keine Schnittstelle gibt.
import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { BrowserContext } from '@playwright/test';
import { createKey } from '../../src/lib/server/auth/keys';
import { accountFor, createSession } from '../../src/lib/server/auth/session';

export const provider = 'http://127.0.0.1:4174';
export const app = 'http://127.0.0.1:4173';

export function withDb<T>(use: (db: Database.Database) => T): T {
	const db = new Database('.e2e-data/data/app.db');
	try {
		return use(db);
	} finally {
		db.close();
	}
}

/**
 * Ein Schlüssel für das Konto dieses Nutzers (wird bei Bedarf angelegt). Jeder Testprozess hat eigene
 * Konten: Nach einem Fehlschlag startet Playwright einen neuen Prozess, der seine Testdaten neu
 * anlegt, und die dürfen nicht an denen des alten scheitern.
 */
export const keyFor = (user: string, readOnly = false): string =>
	withDb((db) =>
		createKey(db, accountFor(db, provider, `${user}-${process.pid}`), 'Browsertest', readOnly).secret
	);

/** Meldet den Browser als diesen Nutzer an, ohne Umweg über den Anmeldedienst; dasselbe Konto wie `keyFor`. */
export async function signInAs(context: BrowserContext, user: string): Promise<void> {
	const value = withDb((db) =>
		createSession(db, accountFor(db, provider, `${user}-${process.pid}`), new Date())
	);
	await context.addCookies([{ name: 'bs_session', value, url: app, httpOnly: true, sameSite: 'Lax' }]);
}

export interface Reply {
	status: number;
	headers: Headers;
	body: any;
}

/** Ruft `/api/v1` auf. Mit Body oder anderer Methode als GET geht `content-type: application/json` mit. */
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

/** Wie `rest`, erwartet aber eine Antwort mit diesem Status und liefert nur den Inhalt. */
export async function restOk(
	token: string,
	method: string,
	path: string,
	body?: unknown,
	status = 200
) {
	const reply = await rest(token, method, path, body);
	if (reply.status !== status) {
		throw new Error(`${method} ${path}: ${reply.status} statt ${status}: ${JSON.stringify(reply.body)}`);
	}
	return reply.body;
}

let counter = 0;
/** Ein Name, den es in diesem Testlauf nur einmal gibt. */
export const unique = (prefix: string): string => `${prefix} ${++counter}`;

/**
 * Ein Nutzer für `beforeAll`, bei jedem Aufruf ein anderer: Playwright kann `beforeAll` im selben Prozess
 * mehrmals ausführen, und dann gibt es die Testdaten des Kontos schon.
 */
export const freshUser = (prefix: string): string => unique(prefix).replace(' ', '-');

/** Legt einen Standort an und liefert seine Nummer. */
export async function newLocation(token: string, name = unique('Ort')): Promise<number> {
	return (await restOk(token, 'POST', '/locations', { name }, 201)).id;
}

/** Legt ein Spiel an (mit allen Angaben aus `extra`) und liefert es. */
export async function newGame(token: string, locationId: number, extra: Record<string, unknown> = {}) {
	return restOk(token, 'POST', '/games', { title: unique('Spiel'), locationId, ...extra }, 201);
}

/** Verbindet sich wie ein KI-Programm über MCP; `close` beendet die Verbindung. */
export async function connect(token: string): Promise<Client> {
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL('/mcp', app), {
			requestInit: { headers: { authorization: `Bearer ${token}` } }
		})
	);
	return client;
}
