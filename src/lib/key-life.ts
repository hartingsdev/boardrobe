// How long a key works. Also runs in the browser: nothing from `src/lib/server`.

/** The templates, plus no end and a day of one's own. */
export const LIFETIMES = ['30', '90', '365', 'none', 'custom'] as const;
export type Lifetime = (typeof LIFETIMES)[number];

export const LIFETIME_LABELS: Record<Lifetime, string> = {
	'30': '30 days',
	'90': '90 days',
	'365': '1 year',
	none: 'No end',
	custom: 'Until a day you pick'
};
export const DEFAULT_LIFETIME: Lifetime = '90';

const DAY_MS = 86_400_000;

/** The calendar day `days` after `day`, both `YYYY-MM-DD`. */
export const addDays = (day: string, days: number): string =>
	new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Days from one calendar day to another. */
export const daysBetween = (from: string, to: string): number =>
	(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

/** The last day of a key that gets this template today; `null` for no end. */
export const lastDay = (lifetime: Exclude<Lifetime, 'custom'>, today: string): string | null =>
	lifetime === 'none' ? null : addDays(today, Number(lifetime));

/** The template with which a key from `start` got its last day, so that rotating suggests it again. */
export function lifetimeOf(start: string, expiresOn: string | null): Lifetime {
	if (expiresOn === null) return 'none';
	const days = String(daysBetween(start, expiresOn));
	return LIFETIMES.find((lifetime) => lifetime === days) ?? 'custom';
}
