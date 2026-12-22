-- Links that show the shelf of an account to people without one. Whoever has the link sees the games on the shelf, so
-- only the hash of its secret is here, as with keys: neither the database nor a backup is enough to open one.
CREATE TABLE share_links (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	token_hash TEXT NOT NULL UNIQUE,
	-- Whom it is for. Only the owner sees this.
	note TEXT,
	-- The name at the top of the shared page; empty: the page names nobody.
	shown_name TEXT,
	created_at TEXT NOT NULL,
	-- Last calendar day (Europe/Berlin) on which it works; empty: no end.
	expires_on TEXT
);
CREATE INDEX idx_share_links_account_id ON share_links (account_id);
