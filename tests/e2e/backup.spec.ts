import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import Database from 'better-sqlite3';

// Der Server holt beim Start eine fehlende Sicherung nach (src/hooks.server.ts). Wie eine Sicherung
// entsteht, prüfen tests/unit/backup*.test.ts; hier geht es um den Anschluss im gebauten Server.
const days = () => {
	try {
		return readdirSync('.e2e-data/backup').filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name));
	} catch {
		return [];
	}
};

test('der Server legt beim Start eine Sicherung an, die sich öffnen lässt', async () => {
	await expect.poll(() => days().length).toBeGreaterThan(0);

	const folder = `.e2e-data/backup/${days().sort().at(-1)}`;
	expect(readdirSync(folder).sort()).toEqual(['app.db', 'images']);
	const copy = new Database(`${folder}/app.db`, { readonly: true, fileMustExist: true });
	try {
		expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(copy.pragma('user_version', { simple: true })).toBeGreaterThanOrEqual(1);
	} finally {
		copy.close();
	}
});
