// Whose data a call is about, and with which right. Every function that touches data of an account takes this
// instead of a plain number, so an id from a request can never end up in its place.
//
// No imports: the browser tests load this together with `auth/` straight into their process, where `#lib/…` does
// not resolve.

/** Not exported: an object written by hand is neither an `Owner` nor a `GrantedReader`. */
declare const proven: unique symbol;

/** The person the data belongs to. May read and change everything in the account. */
export interface Owner {
	readonly right: 'owner';
	readonly accountId: number;
	readonly [proven]: true;
}

/**
 * Somebody who was allowed to look at the collection of `accountId`, which is not their own. Nobody is yet, so nothing
 * creates one. A function that such a reader may call says so with `Owner | GrantedReader`; `Owner` alone keeps
 * them out, and tests/unit/scope.test.ts lists the functions that let them in.
 */
export interface GrantedReader {
	readonly right: 'reader';
	readonly accountId: number;
	readonly [proven]: true;
}

/**
 * The owner of an account whose id was just read from the database for a session, a key or a token. Only `auth/session.ts` and
 * `auth/keys.ts` may call this, and tests; tests/unit/scope.test.ts checks it.
 */
export const ownerOf = (accountId: number): Owner => ({ right: 'owner', accountId }) as Owner;
