-- Tags return beside the categories, as a list of their own per account, and a game can be kept at several
-- locations.
CREATE TABLE tags (
	id INTEGER PRIMARY KEY,
	account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	name_key TEXT NOT NULL,
	UNIQUE (account_id, name_key)
);
CREATE TABLE game_tags (
	game_id INTEGER NOT NULL REFERENCES games (id) ON DELETE CASCADE,
	tag_id INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
	position INTEGER NOT NULL,
	PRIMARY KEY (game_id, tag_id)
);
CREATE INDEX idx_game_tags_tag_id ON game_tags (tag_id);

-- Migration 0005 turned every tag into a category. What is not in the list every account started with
-- therefore was a tag and becomes one again; the eight of the list stay categories.
INSERT INTO tags (account_id, name, name_key)
SELECT account_id, name, name_key FROM categories
WHERE name_key NOT IN ('family', 'strategy', 'party', 'thematic', 'abstract', 'children', 'war', 'customizable')
ORDER BY id;

INSERT INTO game_tags (game_id, tag_id, position)
SELECT gc.game_id, t.id, gc.position
FROM game_categories gc
	JOIN categories c ON c.id = gc.category_id
	JOIN tags t ON t.account_id = c.account_id AND t.name_key = c.name_key;

DELETE FROM categories
WHERE EXISTS (SELECT 1 FROM tags t WHERE t.account_id = categories.account_id AND t.name_key = categories.name_key);

-- The mark “estimated” follows: to whatever the game has now.
UPDATE games SET estimated = (
	SELECT json_group_array(value ORDER BY place, second) FROM (
		SELECT mark.key AS place, 0 AS second, mark.value AS value FROM json_each(games.estimated) mark
		WHERE mark.value <> 'categories' OR EXISTS (SELECT 1 FROM game_categories gc WHERE gc.game_id = games.id)
		UNION ALL
		SELECT mark.key, 1, 'tags' FROM json_each(games.estimated) mark
		WHERE mark.value = 'categories' AND EXISTS (SELECT 1 FROM game_tags gt WHERE gt.game_id = games.id)
	)
)
WHERE EXISTS (SELECT 1 FROM json_each(games.estimated) mark WHERE mark.value = 'categories');

-- Further locations of a game, besides `games.location_id`. That one stays the first: plays suggest it.
CREATE TABLE game_further_locations (
	game_id INTEGER NOT NULL REFERENCES games (id) ON DELETE CASCADE,
	location_id INTEGER NOT NULL REFERENCES locations (id) ON DELETE CASCADE,
	PRIMARY KEY (game_id, location_id)
);
CREATE INDEX idx_game_further_locations_location_id ON game_further_locations (location_id);
