-- More details of a game: edition and year, a short description, minimum age, complexity as a number, the
-- BoardGameGeek rating with the day it was looked up, links, categories, how it plays and getting started.
-- All of them are optional and start empty; what is already stored stays as it is.
--
-- Again `games` is not rebuilt, see 0002. The fixed values of `mode`, and those in the JSON lists
-- `categories` and `feel`, are in src/lib/games/types.ts; a test compares those of `mode` with the check.
ALTER TABLE games ADD COLUMN edition TEXT;
ALTER TABLE games ADD COLUMN year INTEGER;
ALTER TABLE games ADD COLUMN description TEXT;
ALTER TABLE games ADD COLUMN min_age INTEGER;
-- While `weight` is known, `complexity` follows from it; the domain logic keeps the two in step.
ALTER TABLE games ADD COLUMN weight REAL CHECK (weight BETWEEN 1 AND 5);
ALTER TABLE games ADD COLUMN bgg_rating REAL CHECK (bgg_rating BETWEEN 1 AND 10);
-- Calendar date (YYYY-MM-DD) in Europe/Berlin, like `played_on`.
ALTER TABLE games ADD COLUMN bgg_rated_on TEXT CHECK (date(bgg_rated_on) IS bgg_rated_on);
ALTER TABLE games ADD COLUMN bgg_url TEXT;
ALTER TABLE games ADD COLUMN rules_url TEXT;
ALTER TABLE games ADD COLUMN categories TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(categories));
ALTER TABLE games ADD COLUMN mode TEXT CHECK (mode IN ('competitive', 'cooperative', 'teams'));
ALTER TABLE games ADD COLUMN feel TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(feel));
ALTER TABLE games ADD COLUMN setup_minutes INTEGER;
ALTER TABLE games ADD COLUMN explain_minutes INTEGER;

-- Who can explain the rules of a game.
CREATE TABLE game_explainers (
	game_id INTEGER NOT NULL REFERENCES games (id) ON DELETE CASCADE,
	player_id INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
	PRIMARY KEY (game_id, player_id)
);
CREATE INDEX idx_game_explainers_player_id ON game_explainers (player_id);
