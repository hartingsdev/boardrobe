-- So that access ends when the sign-in service ends it: the app keeps the refresh token of the last sign-in and asks
-- with it from time to time. `refresh_token` is encrypted with a key from SESSION_SECRET.
ALTER TABLE accounts ADD COLUMN refresh_token TEXT;
ALTER TABLE accounts ADD COLUMN checked_at TEXT;
-- 1: sessions and keys of this account are refused until the person signs in again.
ALTER TABLE accounts ADD COLUMN sign_in_needed INTEGER NOT NULL DEFAULT 0;
-- Accounts from before have no token yet, so one sign-in is needed once.
UPDATE accounts SET sign_in_needed = 1;
DELETE FROM sessions;
