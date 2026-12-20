import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { todayInBerlin } from '#lib/games/dates.js';
import { dayText } from '#lib/games/format.js';
import { dateSchema, nameSchema } from '#lib/games/types.js';
import { daysBetween, lastDay, LIFETIMES, lifetimeOf } from '#lib/key-life.js';
import { createKey, listKeys, revokeKey, rotateKey } from '#lib/server/auth/keys.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/** This many days before its end the list points out a key. */
const SOON = 7;

const dayOf = (timestamp: string) => todayInBerlin(new Date(timestamp));
/** The day in Berlin of a point in time as “1 Dec 2026”. */
const day = (timestamp: string) => dayText(dayOf(timestamp));
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const dayAndTime = (timestamp: string) => `${day(timestamp)}, ${time.format(new Date(timestamp))}`;

/** When a key ends, in words, and whether that needs attention. */
function end(expiresOn: string | null, today: string): { text: string; state: 'fine' | 'soon' | 'expired' } {
	if (expiresOn === null) return { text: 'Works without an end', state: 'fine' };
	const days = daysBetween(today, expiresOn);
	if (days < 0) return { text: `Expired after ${dayText(expiresOn)}`, state: 'expired' };
	if (days > SOON) return { text: `Works until ${dayText(expiresOn)}`, state: 'fine' };
	return { text: days === 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`, state: 'soon' };
}

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	const { config } = getRuntime();
	const now = new Date();
	const today = todayInBerlin(now);
	return {
		mcpUrl: new URL('/mcp', config.origin).href,
		/** Only with a separate client for AI programs: the id of the app's own client helps nobody without its secret. */
		clientId: config.mcpClient?.clientId ?? null,
		today,
		keys: listKeys(db, accountId).map((key) => ({
			id: key.id,
			name: key.name,
			readOnly: key.readOnly,
			created: day(key.createdAt),
			rotated: key.rotatedAt === null ? null : day(key.rotatedAt),
			lastUsed: key.lastUsedAt === null ? null : day(key.lastUsedAt),
			end: end(key.expiresOn, today),
			lifetime: lifetimeOf(dayOf(key.rotatedAt ?? key.createdAt), key.expiresOn),
			/** Until when the secret before the last rotation still works, if it does. */
			oldUntil: key.previousUntil !== null && key.previousUntil > now.toISOString() ? dayAndTime(key.previousUntil) : null
		}))
	};
};

/** The last day of the key according to the form, `null` without an end. */
function expiresOn(form: FormData, now: Date): string | null {
	const today = todayInBerlin(now);
	const schema = z.enum(LIFETIMES, { error: 'Choose how long the key should work.' });
	const lifetime = parseInput(schema, form.get('lifetime'), 'lifetime');
	if (lifetime !== 'custom') return lastDay(lifetime, today);
	const until = dateSchema.safeParse(form.get('until'));
	if (!until.success) throw new DomainError('invalid', 'Pick the last day on which the key should work.', 'until');
	if (until.data < today) throw new DomainError('invalid', 'This day is over. Pick today or a later one.', 'until');
	return until.data;
}

/**
 * A form sent in the ordinary way would get a new page that does not show the key but carries it in its source. So
 * only in the background, where the browser can display it.
 */
function onlyInBackground(request: Request): void {
	if (request.headers.get('x-sveltekit-action') !== 'true') error(400, 'Reload the page and then try again.');
}

// A new key is only in the one response to these actions; what is stored is its hash.
export const actions = {
	create: (event) => {
		onlyInBackground(event.request);
		return formAction(event, ({ db, accountId, form }) => {
			const name = parseInput(nameSchema, String(form.get('name') ?? ''), 'name');
			const end = expiresOn(form, new Date());
			return { name, secret: createKey(db, accountId, name, form.has('readOnly'), end).secret };
		});
	},
	rotate: (event) => {
		onlyInBackground(event.request);
		return formAction(event, ({ db, accountId, form, id }) => {
			const now = new Date();
			const choice = { expiresOn: expiresOn(form, now), overlap: form.get('old') === 'later' };
			const { name, secret, previousUntil } = rotateKey(db, accountId, id(), choice, now);
			const old =
				previousUntil > now.toISOString()
					? `The old key works until ${dayAndTime(previousUntil)}.`
					: 'The old key no longer works.';
			return { name, secret, old };
		});
	},
	revoke: (event) => formAction(event, ({ db, accountId, id }) => revokeKey(db, accountId, id()))
} satisfies Actions;
