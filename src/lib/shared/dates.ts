// Also runs in the browser: import nothing, nothing from `src/lib/server`, no Node modules.

const berlinDay = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Europe/Berlin',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** The calendar day `YYYY-MM-DD` in Europe/Berlin at this point in time. */
export function todayInBerlin(now: Date): string {
	const parts = berlinDay.formatToParts(now);
	const part = (type: string) => parts.find((p) => p.type === type)?.value;
	return `${part('year')}-${part('month')}-${part('day')}`;
}

const day = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

/** A calendar day `YYYY-MM-DD` as “1 Dec 2026”. */
export const dayText = (date: string): string => day.format(new Date(`${date}T00:00:00Z`));
