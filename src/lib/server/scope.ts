// Whose data a call is about, and with which right. Functions that touch data of an account take an `Owner`
// instead of an id. The compiler refuses numbers, objects written by hand and copies of an owner (`{ ...owner }`).
// It cannot refuse a value of type `any`, such as the result of `JSON.parse`: that one fails in `accountOf`, when the
// account is read. tests/unit/scope.test.ts checks who may call `ownerOf` and that nobody reads the id past `accountOf`.
// The same holds for a `GrantedReader`, `readerOf` and `sharedAccountOf`.
//
// No imports: the browser tests load this together with `auth/` straight into their process, where `#lib/…` does
// not resolve.

class OwnerScope {
	// A private field makes the type match only objects from this class; copies do not have it.
	readonly #proven = true;
	readonly right = 'owner';
	readonly accountId: number;

	constructor(accountId: number) {
		this.accountId = accountId;
		// `Object.assign(owner, form)` would compile.
		Object.freeze(this);
	}

	static accountOf(owner: OwnerScope): number {
		if (!(#proven in owner)) throw new TypeError('Not an owner');
		return owner.accountId;
	}
}

class ReaderScope {
	readonly #granted = true;
	readonly right = 'reader';
	readonly accountId: number;

	constructor(accountId: number) {
		this.accountId = accountId;
		Object.freeze(this);
	}

	static accountOf(reader: ReaderScope): number {
		if (!(#granted in reader)) throw new TypeError('Not a reader');
		return reader.accountId;
	}
}

/** The person the data belongs to. May read and change everything in the account. */
export type Owner = OwnerScope;

/**
 * Somebody who was allowed to look at the collection of `accountId`, which is not their own: whoever opened a link to
 * the shelf. A function that such a reader may call takes a `GrantedReader`; `Owner` keeps them out, and
 * tests/unit/scope.test.ts lists every place that mentions them.
 */
export type GrantedReader = ReaderScope;

/**
 * The owner of an account whose id was just read from the database for a session, a key or a token. Only
 * `auth/session.ts` and `auth/keys.ts` may call this, and tests.
 */
export const ownerOf = (accountId: number): Owner => new OwnerScope(accountId);

/** The id of the account, for a query. Throws for anything that does not come from `ownerOf`. */
export const accountOf = (owner: Owner): number => OwnerScope.accountOf(owner);

/** The reader of an account, after a link was checked. Only `auth/links.ts` may call this, and tests. */
export const readerOf = (accountId: number): GrantedReader => new ReaderScope(accountId);

/**
 * The id of the account a reader may look at, for a query. Throws for anything that does not come from `readerOf`. It
 * is separate from `accountOf`, so that no query for owners runs for a reader by accident.
 */
export const sharedAccountOf = (reader: GrantedReader): number => ReaderScope.accountOf(reader);
