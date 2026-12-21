import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Database } from '#lib/server/db.js';
import { createKey, listKeys, revokeKey } from '#lib/server/auth/keys.js';
import { createSession } from '#lib/server/auth/session.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { createGame, deleteGame, getGame, searchGames, updateGame } from '#lib/server/domain/games.js';
import { allPlayers, createPlayer } from '#lib/server/domain/players.js';
import { createPlay, listPlays } from '#lib/server/domain/plays.js';
import { statistics } from '#lib/server/domain/stats.js';
import { removeImage, type ImageConfig } from '#lib/server/images.js';
import { ownerOf, type GrantedReader, type Owner } from '#lib/server/scope.js';

// The types are the guard, so most of this file is checked by `npm run check` and not when the tests run.

/** Every module with functions that take an account. A new file in domain/ has to be added (checked below). */
interface Modules {
	'auth/keys': typeof import('#lib/server/auth/keys.js');
	'auth/session': typeof import('#lib/server/auth/session.js');
	'domain/errors': typeof import('#lib/server/domain/errors.js');
	'domain/expansions': typeof import('#lib/server/domain/expansions.js');
	'domain/export': typeof import('#lib/server/domain/export.js');
	'domain/games': typeof import('#lib/server/domain/games.js');
	'domain/import': typeof import('#lib/server/domain/import.js');
	'domain/labels': typeof import('#lib/server/domain/labels.js');
	'domain/locations': typeof import('#lib/server/domain/locations.js');
	'domain/players': typeof import('#lib/server/domain/players.js');
	'domain/plays': typeof import('#lib/server/domain/plays.js');
	'domain/ranges': typeof import('#lib/server/domain/ranges.js');
	'domain/start-categories': typeof import('#lib/server/domain/start-categories.js');
	'domain/stats': typeof import('#lib/server/domain/stats.js');
	images: typeof import('#lib/server/images.js');
	operations: typeof import('#lib/server/operations.js');
	'play-choices': typeof import('#lib/server/play-choices.js');
}

/** `true` if one of the parameters accepts a granted reader. `unknown` does not count: it accepts everything. */
type Accepts<Parameters extends unknown[]> = {
	[Index in keyof Parameters]: unknown extends Parameters[Index]
		? never
		: GrantedReader extends Parameters[Index]
			? true
			: never;
}[number];

/** The names of the functions of a module that a granted reader may call. */
type OpenTo<Module> = {
	[Name in keyof Module]: Module[Name] extends (...parameters: infer Parameters) => unknown
		? true extends Accepts<Parameters>
			? Name
			: never
		: never;
}[keyof Module];

/**
 * The functions a granted reader may call, today none. `npm run check` fails if one is missing here or listed
 * without being open. Before you add one, make sure that it returns nothing private: no notes, plays, people,
 * statistics or keys.
 */
const OPEN: { [Path in keyof Modules]: Record<OpenTo<Modules[Path]>, true> } = {
	'auth/keys': {},
	'auth/session': {},
	'domain/errors': {},
	'domain/expansions': {},
	'domain/export': {},
	'domain/games': {},
	'domain/import': {},
	'domain/labels': {},
	'domain/locations': {},
	'domain/players': {},
	'domain/plays': {},
	'domain/ranges': {},
	'domain/start-categories': {},
	'domain/stats': {},
	images: {},
	operations: {},
	'play-choices': {}
};

/** Never called. Each line has to be a type error; if one no longer is, `npm run check` reports the comment above it. */
export function refused(db: Database, config: ImageConfig, reader: GrantedReader): void {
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

	// Neither a number nor an object from a request is an owner.
	// @ts-expect-error
	getGame(db, 1, 1);
	// @ts-expect-error
	getGame(db, { right: 'owner', accountId: 1 }, 1);
	// @ts-expect-error
	const owner: Owner = JSON.parse('{}') as { right: 'owner'; accountId: number };
	void owner;
}

/** Never called: a function that says so accepts both. */
export function accepted(owner: Owner, reader: GrantedReader): void {
	const shared = (viewer: Owner | GrantedReader) => viewer.accountId;
	shared(owner);
	shared(reader);
}

const server = fileURLToPath(new URL('../../src/lib/server/', import.meta.url));
const src = fileURLToPath(new URL('../../src/', import.meta.url));
const sources = readdirSync(src, { recursive: true, encoding: 'utf8' })
	.filter((name) => /\.(?:ts|svelte)$/.test(name))
	.map((name) => ({ name, text: readFileSync(src + name, 'utf8') }));
const containing = (pattern: RegExp) =>
	sources.filter(({ text }) => pattern.test(text)).map(({ name }) => name).sort();

describe('the scope of a call', () => {
	it('names the account and the right', () => {
		expect(ownerOf(7)).toEqual({ right: 'owner', accountId: 7 });
	});

	it('is created only where a session, a key or a token has been checked', () => {
		expect(containing(/\bownerOf\b/)).toEqual([
			'lib/server/auth/keys.ts',
			'lib/server/auth/session.ts',
			'lib/server/scope.ts'
		]);
		expect(containing(/\bas (?:unknown as )?(?:Owner|GrantedReader)\b/)).toEqual(['lib/server/scope.ts']);
	});

	it('is never replaced by a plain number', () => {
		expect(containing(/\baccountId\??: number\b/)).toEqual(['lib/server/scope.ts']);
	});

	it('is checked for every file in domain/', () => {
		const files = readdirSync(`${server}domain`).map((name) => `domain/${name.replace(/\.ts$/, '')}`);
		expect(Object.keys(OPEN).filter((path) => path.startsWith('domain/')).sort()).toEqual(files.sort());
	});
});
