-- The values of complexity and motif in English instead of German.
-- The allowed motifs are also in MOTIFS (src/lib/games/types.ts); a test compares the two.
--
-- Again `games` is not rebuilt, see 0002. A check cannot be changed, so each detail gets a new column with
-- the converted values; the old one goes away together with its check. NULL (unknown) matches no WHEN and
-- stays NULL.
ALTER TABLE games ADD COLUMN complexity_en TEXT CHECK (complexity_en IN ('light', 'medium', 'heavy'));
UPDATE games SET complexity_en = CASE complexity
	WHEN 'leicht' THEN 'light'
	WHEN 'mittel' THEN 'medium'
	WHEN 'schwer' THEN 'heavy'
END;
ALTER TABLE games DROP COLUMN complexity;
ALTER TABLE games RENAME COLUMN complexity_en TO complexity;

ALTER TABLE games ADD COLUMN motif_en TEXT CHECK (motif_en IN (
	'mountains', 'bird', 'planet', 'mars', 'tiles', 'factory', 'castle',
	'island', 'agents', 'pyramid', 'crown', 'tree', 'dice', 'pencil',
	'meeples', 'globe', 'cauldron', 'field', 'moon', 'gem', 'train'
));
UPDATE games SET motif_en = CASE motif
	WHEN 'berge' THEN 'mountains'
	WHEN 'vogel' THEN 'bird'
	WHEN 'planet' THEN 'planet'
	WHEN 'mars' THEN 'mars'
	WHEN 'fliesen' THEN 'tiles'
	WHEN 'fabrik' THEN 'factory'
	WHEN 'burg' THEN 'castle'
	WHEN 'insel' THEN 'island'
	WHEN 'agenten' THEN 'agents'
	WHEN 'pyramide' THEN 'pyramid'
	WHEN 'krone' THEN 'crown'
	WHEN 'baum' THEN 'tree'
	WHEN 'wuerfel' THEN 'dice'
	WHEN 'stift' THEN 'pencil'
	WHEN 'figuren' THEN 'meeples'
	WHEN 'globus' THEN 'globe'
	WHEN 'kessel' THEN 'cauldron'
	WHEN 'feld' THEN 'field'
	WHEN 'mond' THEN 'moon'
	WHEN 'edelstein' THEN 'gem'
	WHEN 'zug' THEN 'train'
END;
ALTER TABLE games DROP COLUMN motif;
ALTER TABLE games RENAME COLUMN motif_en TO motif;
