// Days as the app counts them. Midnight in Berlin can fall into any test: a day taken before it is yesterday afterwards.
import { addDays } from '../../src/lib/shared/key-life';
import { todayInBerlin } from '../../src/lib/shared/dates';

export { addDays };
export { daysBetween } from '../../src/lib/shared/key-life';

/** Today in Berlin like in the app. */
export const today = () => todayInBerlin(new Date());

/** The calendar day this many days ago. */
export const daysAgo = (days: number) => addDays(today(), -days);

/** Does something that has to begin and end on the same day, again if midnight fell into it, and returns that day. */
export async function onOneDay(run: (day: string) => Promise<unknown>): Promise<string> {
	for (;;) {
		const day = today();
		await run(day);
		if (day === today()) return day;
	}
}
