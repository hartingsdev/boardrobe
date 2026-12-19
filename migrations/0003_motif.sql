-- The motif of a game (which scene its poster shows, empty: by its kind) and eight colours instead of six.
-- Migration 0004 later replaced the motif values listed here with English ones.
--
-- Again `games` is not rebuilt, see 0002. A check cannot be changed, so the colour gets a new column with
-- the converted values; the old one goes away together with its check.
ALTER TABLE games ADD COLUMN motif TEXT CHECK (motif IN (
	'berge', 'vogel', 'planet', 'mars', 'fliesen', 'fabrik', 'burg',
	'insel', 'agenten', 'pyramide', 'krone', 'baum', 'wuerfel', 'stift',
	'figuren', 'globus', 'kessel', 'feld', 'mond', 'edelstein', 'zug'
));

ALTER TABLE games ADD COLUMN poster_color INTEGER CHECK (poster_color BETWEEN 1 AND 8);
UPDATE games SET poster_color = CASE color
	WHEN 1 THEN 3 -- red: orange
	WHEN 2 THEN 1 -- yellow: yellow
	WHEN 3 THEN 5 -- green: light green
	WHEN 4 THEN 4 -- blue: night blue
	WHEN 5 THEN 8 -- violet: lilac
	WHEN 6 THEN 7 -- turquoise: teal
END;
ALTER TABLE games DROP COLUMN color;
ALTER TABLE games RENAME COLUMN poster_color TO color;
