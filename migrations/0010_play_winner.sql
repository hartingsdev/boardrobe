-- Who won a play. The mark is on the people of the play itself, so nobody else can have won it. Without any mark
-- nothing was recorded, as for every play so far.
ALTER TABLE play_players ADD COLUMN won INTEGER NOT NULL DEFAULT 0 CHECK (won IN (0, 1));
ALTER TABLE play_guests ADD COLUMN won INTEGER NOT NULL DEFAULT 0 CHECK (won IN (0, 1));
-- For a cooperative game: won (1) or lost (0) together; empty: not recorded, which is not the same as lost.
ALTER TABLE plays ADD COLUMN won INTEGER CHECK (won IN (0, 1));
