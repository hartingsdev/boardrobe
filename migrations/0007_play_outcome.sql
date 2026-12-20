-- How a play went, one answer for the whole table; empty: not answered, as for every play so far. It is about
-- this one evening and no rating of the game. The reasons are a JSON list and belong only to “didn’t fit”.
ALTER TABLE plays ADD COLUMN outcome TEXT CHECK (outcome IN ('great', 'okay', 'didnt_fit'));
ALTER TABLE plays ADD COLUMN outcome_reasons TEXT NOT NULL DEFAULT '[]'
	CHECK (json_valid(outcome_reasons) AND (outcome_reasons = '[]' OR outcome IS 'didnt_fit'));
