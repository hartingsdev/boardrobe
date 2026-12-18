-- Schritt 1: Konten, Anmeldung, Standorte, Mitspieler, Spiele, Partien, BGG-Daten.
-- Alle Zeitpunkte sind ISO-8601-Text in UTC (YYYY-MM-DDTHH:MM:SS.mmmZ); `played_on` ist ein
-- Kalenderdatum (YYYY-MM-DD) in Europe/Berlin. JSON-Spalten enthalten gültiges JSON.

CREATE TABLE accounts (
	id INTEGER PRIMARY KEY,
	issuer TEXT NOT NULL,
	sub TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	main_location_id INTEGER REFERENCES locations (id) ON DELETE SET NULL,
	UNIQUE (issuer, sub)
);

CREATE TABLE sessions (
	token_hash TEXT PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_account_id ON sessions (account_id);

CREATE TABLE api_keys (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	key_hash TEXT NOT NULL UNIQUE,
	read_only INTEGER NOT NULL DEFAULT 0 CHECK (read_only IN (0, 1)),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	last_used_at TEXT
);
CREATE INDEX idx_api_keys_account_id ON api_keys (account_id);

-- name_key, title_key: textKey() des Namens, für Eindeutigkeit und Suche.
CREATE TABLE locations (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	UNIQUE (account_id, name_key)
);

CREATE TABLE players (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL,
	UNIQUE (account_id, name_key)
);

-- Ein Standort mit Spielen lässt sich nicht löschen; archivierte Spiele haben keinen Standort.
-- tags: JSON-Array von Text. estimated: JSON-Array der von der KI geschätzten Felder.
CREATE TABLE games (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	title_key TEXT NOT NULL,
	location_id INTEGER REFERENCES locations (id),
	min_players INTEGER,
	max_players INTEGER,
	min_minutes INTEGER,
	max_minutes INTEGER,
	complexity TEXT CHECK (complexity IN ('leicht', 'mittel', 'schwer')),
	tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
	estimated TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(estimated)),
	note TEXT,
	color INTEGER CHECK (color BETWEEN 1 AND 6),
	played_before INTEGER CHECK (played_before IN (0, 1)),
	bgg_id INTEGER,
	image_id TEXT,
	archived_at TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	CHECK (archived_at IS NOT NULL OR location_id IS NOT NULL)
);
CREATE INDEX idx_games_account_id ON games (account_id);
CREATE INDEX idx_games_location_id ON games (location_id);

-- Partien behalten den Standortnamen (location_name), wenn der Standort gelöscht wird.
-- request_id: vom Client vergebene Kennung, macht das Eintragen wiederholbar.
CREATE TABLE plays (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	game_id INTEGER NOT NULL REFERENCES games (id),
	played_on TEXT NOT NULL CHECK (date(played_on) IS played_on),
	location_id INTEGER REFERENCES locations (id) ON DELETE SET NULL,
	location_name TEXT,
	note TEXT,
	request_id TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	UNIQUE (account_id, request_id)
);
CREATE INDEX idx_plays_account_id_played_on ON plays (account_id, played_on);
CREATE INDEX idx_plays_game_id ON plays (game_id);
CREATE INDEX idx_plays_location_id ON plays (location_id);

CREATE TABLE play_players (
	play_id INTEGER NOT NULL REFERENCES plays (id) ON DELETE CASCADE,
	player_id INTEGER NOT NULL REFERENCES players (id),
	PRIMARY KEY (play_id, player_id)
);
CREATE INDEX idx_play_players_player_id ON play_players (player_id);

-- Unveränderte Werte von BoardGameGeek, getrennt von den eigenen Angaben. Gehört keinem Konto.
CREATE TABLE bgg_data (
	bgg_id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	min_players INTEGER,
	max_players INTEGER,
	min_minutes INTEGER,
	max_minutes INTEGER,
	average_weight REAL,
	votes TEXT NOT NULL CHECK (json_valid(votes)),
	fetched_at TEXT NOT NULL
);
