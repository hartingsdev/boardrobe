-- More details of a game: edition and year, a short description, minimum age, complexity as a number, the
-- BoardGameGeek rating with the day it was looked up, links, how it plays and getting started;
-- and categories as a list per account, which replaces the free tags.
-- The new details are optional and start empty; what is already stored stays, the tags as categories.
--
-- Again `games` is not rebuilt, see 0002. The fixed values of `mode`, and those in the JSON list `feel`, are in src/lib/games/types.ts; a test compares those of `mode` with the check.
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

-- Categories of an account. name_key: textKey() of the name, as with locations; `text_key` is the same
-- function, provided by the app (src/lib/server/db.ts).
CREATE TABLE categories (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL,
	UNIQUE (account_id, name_key)
);

-- position: the order in which the categories of a game were given. The automatic motif follows the first
-- one it knows.
CREATE TABLE game_categories (
	game_id INTEGER NOT NULL REFERENCES games (id) ON DELETE CASCADE,
	category_id INTEGER NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
	position INTEGER NOT NULL,
	PRIMARY KEY (game_id, category_id)
);
CREATE INDEX idx_game_categories_category_id ON game_categories (category_id);

-- The list every account starts with; new accounts get the same one (START_CATEGORIES, a test compares the two).
INSERT INTO categories (account_id, name, name_key)
SELECT a.id, start.value, text_key(start.value)
FROM accounts a,
	json_each('["Family","Strategy","Party","Thematic","Abstract","Children","War","Customizable"]') start
ORDER BY a.id, start.key;

-- Every tag becomes a category of its account. Spellings that differ only in upper and lower case are one.
INSERT OR IGNORE INTO categories (account_id, name, name_key)
SELECT g.account_id, tag.value, text_key(tag.value)
FROM games g, json_each(g.tags) tag
ORDER BY g.id, tag.key;

INSERT OR IGNORE INTO game_categories (game_id, category_id, position)
SELECT g.id, c.id, tag.key
FROM games g, json_each(g.tags) tag
	JOIN categories c ON c.account_id = g.account_id AND c.name_key = text_key(tag.value);

UPDATE games SET estimated = (
	SELECT json_group_array(iif(mark.value = 'tags', 'categories', mark.value)) FROM json_each(games.estimated) mark
)
WHERE EXISTS (SELECT 1 FROM json_each(games.estimated) mark WHERE mark.value = 'tags');

ALTER TABLE games DROP COLUMN tags;
