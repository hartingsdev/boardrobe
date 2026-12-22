-- The newest version whose notes on the page “What’s new” somebody has seen; empty: none so far, so a dot points there.
-- Whoever is already here gets that dot with the update. A new account starts with the newest version
-- (src/lib/server/auth/session.ts), because it has nothing to catch up on.
ALTER TABLE accounts ADD COLUMN news_seen TEXT;
