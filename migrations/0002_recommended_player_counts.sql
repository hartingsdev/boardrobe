-- Recommended player counts as a detail of their own: two lists of player counts per game, “best with”
-- and “not great with” (JSON array of whole numbers, ascending, no duplicates). The data and the
-- identifier of a third-party service from version 1 go away; the lists start empty.
--
-- `games` is deliberately not rebuilt: `plays` refers to it, and the switch for foreign keys cannot be
-- flipped inside the transaction of a migration. ADD COLUMN and DROP COLUMN change the table in place
-- and leave rows, ids, foreign keys and indexes untouched. The dropped column is in no index, no check
-- and no foreign key; otherwise it could not be removed this way.
ALTER TABLE games ADD COLUMN best_players TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(best_players));
ALTER TABLE games ADD COLUMN poor_players TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(poor_players));
ALTER TABLE games DROP COLUMN bgg_id;
DROP TABLE bgg_data;
