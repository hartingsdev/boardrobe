-- The language somebody has chosen for the interface; empty: no choice, the app follows the browser.
-- There is no CHECK for the languages, because adding one later would mean rebuilding this table, to which nearly all
-- others refer. src/lib/server/domain/account.ts decides what is written, and reads anything unknown as no choice.
ALTER TABLE accounts ADD COLUMN language TEXT;
-- Whoever is already here has only ever seen English and keeps it until they choose.
UPDATE accounts SET language = 'en';
