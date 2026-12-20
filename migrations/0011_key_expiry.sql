-- Keys that expire and can be rotated. Keys from before have no end until they are rotated.
-- Last calendar day (Europe/Berlin) on which the key works; empty: no end.
ALTER TABLE api_keys ADD COLUMN expires_on TEXT;
ALTER TABLE api_keys ADD COLUMN rotated_at TEXT;
-- The secret before the last rotation. It works until `previous_until` and is kept after that, so that whoever still
-- uses it learns why it fails.
ALTER TABLE api_keys ADD COLUMN previous_hash TEXT;
ALTER TABLE api_keys ADD COLUMN previous_until TEXT;
CREATE UNIQUE INDEX api_keys_previous_hash ON api_keys(previous_hash);
