import { readdirSync } from 'node:fs';
import { expect, test } from '../support/test';
import Database from 'better-sqlite3';

// The server makes up for a missing backup when it starts (src/hooks.server.ts). How a backup is made
// is checked by tests/unit/backup*.test.ts; this is about the connection in the built server.
const days = () => {
	try {
		return readdirSync('.e2e-data/backup').filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name));
	} catch {
		return [];
	}
};

test('the server makes a backup when it starts, and it can be opened', async () => {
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
