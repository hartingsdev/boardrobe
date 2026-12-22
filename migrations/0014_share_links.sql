-- Links that show the shelf of an account to people without one. Unlike keys, the secret itself is here, so that its
-- owner can copy a link again at any time: it opens nothing but games, and whoever can read it here can read those too.
CREATE TABLE share_links (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	token TEXT NOT NULL UNIQUE,
	-- Whom it is for. Only the owner sees this.
	note TEXT,
	-- The name at the top of the shared page; empty: the page names nobody.
	shown_name TEXT,
	created_at TEXT NOT NULL,
	-- Last calendar day (Europe/Berlin) on which it works; empty: no end.
	expires_on TEXT
);
CREATE INDEX idx_share_links_account_id ON share_links (account_id);
