import { error } from '@sveltejs/kit';
import { todayInBerlin } from '#lib/shared/dates.js';
import { dateSchema, nameSchema } from '#lib/shared/schemas.js';
import { daysBetween, lastDay, LIFETIMES, lifetimeOf } from '#lib/shared/key-life.js';
import { checkLastDay, createKey, listKeys, revokeKey, rotateKey } from '#lib/server/auth/keys.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { formAction, session } from '#lib/server/pages.js';
import { say } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Texts } from '#lib/texts/index.js';
import { problem } from '#lib/texts/problem.js';
import type { Actions, PageServerLoad } from './$types';

/** This many days before its end the list points out a key. */
const SOON = 7;

/** The day in Berlin of a point in time. */
const dayOf = (timestamp: string) => todayInBerlin(new Date(timestamp));

/** When a key ends, in words, and whether that needs attention. */
function end(
	t: Texts['access'],
	expiresOn: string | null,
	today: string
): { text: string; state: 'fine' | 'soon' | 'expired' } {
	if (expiresOn === null) return { text: t.worksForever, state: 'fine' };
	const days = daysBetween(today, expiresOn);
	if (days < 0) return { text: t.expiredAfter(expiresOn), state: 'expired' };
	if (days > SOON) return { text: t.worksUntil(expiresOn), state: 'fine' };
	return { text: t.expiresIn(days), state: 'soon' };
}

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	const { config } = getRuntime();
	const today = todayInBerlin(new Date());
	return {
		mcpUrl: new URL('/mcp', config.origin).href,
		/** Only with a separate client for AI programs: the id of the app's own client helps nobody without its secret. */
		clientId: config.mcpClient?.clientId ?? null,
		today,
		keys: listKeys(db, owner).map((key) => ({
			id: key.id,
			name: key.name,
			readOnly: key.readOnly,
			created: dayOf(key.createdAt),
			rotated: key.rotatedAt === null ? null : dayOf(key.rotatedAt),
			lastUsed: key.lastUsedAt === null ? null : dayOf(key.lastUsedAt),
			end: end(locals.texts.access, key.expiresOn, today),
			lifetime: lifetimeOf(dayOf(key.rotatedAt ?? key.createdAt), key.expiresOn)
		}))
	};
};

/** The last day of the key according to the form, `null` without an end. */
function expiresOn(form: FormData, now: Date): string | null {
	const lifetime = LIFETIMES.find((one) => one === form.get('lifetime'));
	if (!lifetime) throw new DomainError('invalid', problem('keyLifetime'), 'lifetime');
	if (lifetime !== 'custom') return lastDay(lifetime, todayInBerlin(now));
	const until = dateSchema.safeParse(form.get('until'));
	if (!until.success) throw new DomainError('invalid', problem('keyLastDay'), 'until');
	return checkLastDay(until.data, now, 'until');
}

/**
 * A form sent in the ordinary way would get a new page that does not show the key but carries it in its source. So
 * only in the background, where the browser can display it.
 */
function onlyInBackground({ request, locals }: { request: Request; locals: App.Locals }): void {
	if (request.headers.get('x-sveltekit-action') !== 'true') error(400, say(locals, problem('reloadFirst')));
}

// A new key is only in the one response to these actions; what is stored is its hash.
export const actions = {
	create: (event) => {
		onlyInBackground(event);
		return formAction(event, ({ db, owner, form }) => {
			const name = parseInput(nameSchema, String(form.get('name') ?? ''), 'name');
			const now = new Date();
			const end = expiresOn(form, now);
			return { name, secret: createKey(db, owner, name, form.has('readOnly'), end, now).secret };
		});
	},
	rotate: (event) => {
		onlyInBackground(event);
		return formAction(event, ({ db, owner, form, id }) => {
			const now = new Date();
			return rotateKey(db, owner, id(), expiresOn(form, now), now);
		});
	},
	revoke: (event) => formAction(event, ({ db, owner, id }) => revokeKey(db, owner, id()))
} satisfies Actions;
