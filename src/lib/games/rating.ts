// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.

/** Stimmen je Personenzahl der BGG-Gemeinschaft. Schlüssel sind „1“ bis „n“ und „n+“ (etwa „4+“). */
export type Votes = Record<string, { best: number; recommended: number; notRecommended: number }>;

export type Rating = 'best' | 'recommended' | 'not';

/**
 * Die Einstufung mit den meisten Stimmen für genau diese Personenzahl. Bei Gleichstand an der
 * Spitze, ohne Stimmen oder ohne Angabe für diese Zahl gibt es keine Aussage. „n+“ gilt nur für
 * sich und wird für keine Personenzahl herangezogen.
 */
export function rating(votes: Votes | null, players: number): Rating | null {
	const key = String(players);
	if (votes === null || !Object.hasOwn(votes, key)) return null;
	const { best, recommended, notRecommended } = votes[key];
	const top = Math.max(best, recommended, notRecommended);
	if (!(top > 0)) return null;
	const leaders = [best, recommended, notRecommended].filter((count) => count === top).length;
	if (leaders !== 1) return null;
	return best === top ? 'best' : recommended === top ? 'recommended' : 'not';
}

/** Alle Personenzahlen, für die „am besten“ gilt, aufsteigend; ohne „n+“. */
export function bestWith(votes: Votes | null): number[] {
	if (votes === null) return [];
	return Object.keys(votes)
		.filter((key) => /^[1-9]\d*$/u.test(key))
		.map(Number)
		.filter((players) => rating(votes, players) === 'best')
		.sort((a, b) => a - b);
}
