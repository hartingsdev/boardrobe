// Whose data a call is about, and with which right. Functions that touch data of an account take an `Owner`
// instead of an id. The compiler refuses numbers, objects written by hand and copies of an owner (`{ ...owner }`).
// It cannot refuse a value of type `any`, such as the result of `JSON.parse`: that one fails in `accountOf`, when the
// account is read. tests/unit/scope.test.ts checks who may call `ownerOf` and that nobody reads the id past `accountOf`.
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

declare class ReaderScope {
	#granted: true;
	private constructor();
	readonly right: 'reader';
	readonly accountId: number;
}

/** The person the data belongs to. May read and change everything in the account. */
export type Owner = OwnerScope;

/**
 * Somebody who was allowed to look at the collection of `accountId`, which is not their own. Nobody is yet, so nothing
 * creates one, and there is only the type. A function that such a reader may call says so with `Owner | GrantedReader`;
 * `Owner` alone keeps them out, and tests/unit/scope.test.ts lists every place that mentions them.
 */
export type GrantedReader = ReaderScope;

/**
 * The owner of an account whose id was just read from the database for a session, a key or a token. Only
 * `auth/session.ts` and `auth/keys.ts` may call this, and tests.
 */
export const ownerOf = (accountId: number): Owner => new OwnerScope(accountId);

/** The id of the account, for a query. Throws for anything that does not come from `ownerOf`. */
export const accountOf = (owner: Owner): number => OwnerScope.accountOf(owner);
