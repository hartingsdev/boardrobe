-- Das Motiv eines Spiels (welche Szene sein Plakat zeigt, leer: nach der Art) und acht statt sechs Farben.
-- Die erlaubten Motive stehen auch in MOTIFS (src/lib/games/types.ts); ein Test vergleicht beide.
--
-- `games` wird auch hier nicht neu aufgebaut, siehe 0002. Eine Prüfung lässt sich nicht ändern, darum
-- bekommt die Farbe eine neue Spalte mit den umgesetzten Werten; die alte entfällt samt ihrer Prüfung.
ALTER TABLE games ADD COLUMN motif TEXT CHECK (motif IN (
	'berge', 'vogel', 'planet', 'mars', 'fliesen', 'fabrik', 'burg',
	'insel', 'agenten', 'pyramide', 'krone', 'baum', 'wuerfel', 'stift',
	'figuren', 'globus', 'kessel', 'feld', 'mond', 'edelstein', 'zug'
));

ALTER TABLE games ADD COLUMN poster_color INTEGER CHECK (poster_color BETWEEN 1 AND 8);
UPDATE games SET poster_color = CASE color
	WHEN 1 THEN 3 -- Rot: Orange
	WHEN 2 THEN 1 -- Gelb: Gelb
	WHEN 3 THEN 5 -- Grün: Hellgrün
	WHEN 4 THEN 4 -- Blau: Nachtblau
	WHEN 5 THEN 8 -- Violett: Flieder
	WHEN 6 THEN 7 -- Türkis: Petrol
END;
ALTER TABLE games DROP COLUMN color;
ALTER TABLE games RENAME COLUMN poster_color TO color;
