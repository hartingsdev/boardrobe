import { todayInBerlin } from '#lib/games/dates.js';
import { dayText } from '#lib/games/format.js';
import { nameSchema } from '#lib/games/types.js';
import { createKey, listKeys, revokeKey } from '#lib/server/auth/keys.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/** Der Berliner Tag eines Zeitpunkts als „1. Dez. 2026“. */
const day = (timestamp: string) => dayText(todayInBerlin(new Date(timestamp)));

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return {
		mcpUrl: new URL('/mcp', getRuntime().config.origin).href,
		keys: listKeys(db, accountId).map(({ id, name, readOnly, createdAt, lastUsedAt }) => ({
			id,
			name,
			readOnly,
			created: day(createdAt),
			lastUsed: lastUsedAt === null ? null : day(lastUsedAt)
		}))
	};
};

export const actions = {
	/** Der Schlüssel steht nur in dieser einen Antwort; gespeichert ist sein Hash. */
	anlegen: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			const name = parseInput(nameSchema, String(form.get('name') ?? ''), 'name');
			return { name, secret: createKey(db, accountId, name, form.has('readOnly')).secret };
		}),
	widerrufen: (event) => formAction(event, ({ db, accountId, id }) => revokeKey(db, accountId, id()))
} satisfies Actions;
