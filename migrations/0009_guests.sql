-- Guests belong to one play only and never to the list of players. A guest without a name has none (NULL).
CREATE TABLE play_guests (
	id INTEGER PRIMARY KEY,
	play_id INTEGER NOT NULL REFERENCES plays (id) ON DELETE CASCADE,
	name TEXT
);
CREATE INDEX idx_play_guests_play_id ON play_guests (play_id);

-- When a player was taken off the list; empty for regular players, and so for all there are so far. Plays and
-- games keep referring to the player.
ALTER TABLE players ADD COLUMN retired_at TEXT;
