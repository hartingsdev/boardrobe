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

const berlinTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', timeStyle: 'medium' });

/** The time `HH:MM:SS` in Europe/Berlin at this point in time. */
export const timeInBerlin = (now: Date): string => berlinTime.format(now);
