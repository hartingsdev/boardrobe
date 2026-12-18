// Läuft auch im Browser: nichts importieren, nichts aus `src/lib/server`, keine Node-Module.

const berlinDay = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Europe/Berlin',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** Der Kalendertag `JJJJ-MM-TT` in Europe/Berlin zu diesem Zeitpunkt. */
export function todayInBerlin(now: Date): string {
	const parts = berlinDay.formatToParts(now);
	const part = (type: string) => parts.find((p) => p.type === type)?.value;
	return `${part('year')}-${part('month')}-${part('day')}`;
}
