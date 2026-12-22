// Dates, numbers, lists and sorting: everything `Intl` words differently per language is created here and nowhere
// else. The catalogue of a language holds the result (`Texts['formats']`).

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

/** Which day of the week from Monday, counting from 0. */
export const weekdayOf = (day: string): number => (utc(day).getUTCDay() + 6) % 7;

type Weekdays = readonly [string, string, string, string, string, string, string];

/**
 * The formats of a language. `locale` is the tag for `Intl`. `weekdays` are the short names from Monday; they do not come
 * from `Intl`, because Node and browsers may abbreviate differently, and the page would change on becoming ready.
 */
export function createFormats(locale: string, weekdays: Weekdays) {
	const date = (options: Intl.DateTimeFormatOptions) => {
		const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
		return (day: string): string => format.format(utc(day));
	};
	const list = (type: 'conjunction' | 'disjunction') => {
		const format = new Intl.ListFormat(locale, { type });
		return (entries: readonly (string | number)[]): string => format.format(entries.map(String));
	};
	const collator = new Intl.Collator(locale);
	const rating = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
	const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false });
	const [, decimalSign] = new Intl.NumberFormat(locale).format(0.5);
	const dayOfMonth = date({ day: 'numeric', month: 'long' });
	return {
		/** Short names of the days from Monday. */
		weekdays,
		/** A calendar day `YYYY-MM-DD` as “1 Dec 2026”. */
		day: date({ day: 'numeric', month: 'short', year: 'numeric' }),
		/** As “14 December”, for places where the year is shown above. */
		dayOfMonth,
		/** As “December 2026”. */
		month: date({ month: 'long', year: 'numeric' }),
		/** “a, b and c” */
		and: list('conjunction'),
		/** “a, b or c” */
		or: list('disjunction'),
		/** With exactly one decimal place: “7.8”. Rounded by `toFixed`, because `Intl` rounds some values differently. */
		rating: (value: number): string => rating.format(Number(value.toFixed(1))),
		/** As it is, with at most two decimal places: “2.27”. */
		number: (value: number): string => number.format(value),
		/** For a field in a form: every decimal place there is, with the decimal sign of the language. */
		decimal: (value: number): string => String(value).replace('.', decimalSign),
		/** The order of texts of this language, for `sort`. */
		compare: (a: string, b: string): number => collator.compare(a, b)
	};
}
export type Formats = ReturnType<typeof createFormats>;

const names = new Intl.Collator('en');
/**
 * The order of what people entered: titles and names. The same for every language of the interface, because REST and
 * MCP return these lists too, and because titles are in many languages whatever the interface speaks.
 */
export const compareNames = (a: string, b: string): number => names.compare(a, b);
