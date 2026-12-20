import { error } from '@sveltejs/kit';
import { todayInBerlin } from '#lib/games/dates.js';
import { dayText } from '#lib/games/format.js';
import { nameSchema } from '#lib/games/types.js';
import { createKey, listKeys, revokeKey } from '#lib/server/auth/keys.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/** The day in Berlin of a point in time as “1 Dec 2026”. */
const day = (timestamp: string) => dayText(todayInBerlin(new Date(timestamp)));

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	const { config } = getRuntime();
	return {
		mcpUrl: new URL('/mcp', config.origin).href,
		/** Only with a separate client for AI programs: the id of the app's own client helps nobody without its secret. */
		clientId: config.mcpClient?.clientId ?? null,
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
	/** The key is only in this one response; what is stored is its hash. */
	create: (event) => {
		// A form sent in the ordinary way would get a new page that does not show the key but carries it
		// in its source. So only in the background, where the browser can display it.
		if (event.request.headers.get('x-sveltekit-action') !== 'true') {
			error(400, 'Reload the page and then create the key again.');
		}
		return formAction(event, ({ db, accountId, form }) => {
			const name = parseInput(nameSchema, String(form.get('name') ?? ''), 'name');
			return { name, secret: createKey(db, accountId, name, form.has('readOnly')).secret };
		});
	},
	revoke: (event) => formAction(event, ({ db, accountId, id }) => revokeKey(db, accountId, id()))
} satisfies Actions;
