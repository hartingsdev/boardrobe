-- Expansions as entries of their own at a game, with what they change. Empty details: nothing changes, or
-- it is not known. They go away together with their game.
CREATE TABLE expansions (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	game_id INTEGER NOT NULL REFERENCES games (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL,
	year INTEGER,
	rules_url TEXT,
	min_players INTEGER,
	max_players INTEGER,
	min_minutes INTEGER,
	max_minutes INTEGER,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	UNIQUE (game_id, name_key)
);
CREATE INDEX idx_expansions_account_id ON expansions (account_id);

-- The expansions used in a play. Like the location, a play keeps the name when the expansion is deleted.
CREATE TABLE play_expansions (
	id INTEGER PRIMARY KEY,
	play_id INTEGER NOT NULL REFERENCES plays (id) ON DELETE CASCADE,
	expansion_id INTEGER REFERENCES expansions (id) ON DELETE SET NULL,
	name TEXT NOT NULL,
	UNIQUE (play_id, expansion_id)
);
CREATE INDEX idx_play_expansions_expansion_id ON play_expansions (expansion_id);
