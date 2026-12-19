-- Empfohlene Spielerzahl als eigene Angabe: je Spiel zwei Listen von Personenzahlen, „am besten mit“
-- und „eher nicht mit“ (JSON-Array ganzer Zahlen, aufsteigend, ohne Doppelte). Die Daten und die
-- Kennung eines Fremddienstes aus Stand 1 entfallen; die Listen beginnen leer.
--
-- `games` wird bewusst nicht neu aufgebaut: `plays` verweist darauf, und der Schalter für
-- Fremdschlüssel lässt sich innerhalb der Transaktion einer Migration nicht umlegen. ADD COLUMN und
-- DROP COLUMN ändern die Tabelle an Ort und Stelle und lassen Zeilen, Nummern, Fremdschlüssel und
-- Indizes unberührt. Die entfallende Spalte steht in keinem Index, keiner Prüfung und keinem
-- Fremdschlüssel; sonst ließe sie sich so nicht entfernen.
ALTER TABLE games ADD COLUMN best_players TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(best_players));
ALTER TABLE games ADD COLUMN poor_players TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(poor_players));
ALTER TABLE games DROP COLUMN bgg_id;
DROP TABLE bgg_data;
