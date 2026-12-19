// Reine Logik, läuft auch im Browser: nichts aus `src/lib/server` und keine Node-Module einbinden.

/** Die Filter der Spieleansicht. 0 heißt jeweils „egal“. */
export interface GameFilter {
	text: string;
	players: number;
	minutes: number;
	/** Nur Spiele am Hauptstandort. */
	main: boolean;
}

export const NO_FILTER: GameFilter = { text: '', players: 0, minutes: 0, main: false };

export const PLAYER_CHOICES = [0, 1, 2, 3, 4, 5, 6, 7];
export const MINUTE_CHOICES = [0, 30, 60, 120];

/** Liest die Filter aus der Adresse; was es nicht zur Auswahl gibt, zählt nicht. */
export function parseFilter(params: Pick<URLSearchParams, 'get'>): GameFilter {
	const choice = (name: string, choices: number[]) =>
		choices.find((value) => String(value) === params.get(name)) ?? 0;
	return {
		text: params.get('q') ?? '',
		players: choice('personen', PLAYER_CHOICES),
		minutes: choice('zeit', MINUTE_CHOICES),
		main: params.get('ort') === 'haupt'
	};
}

/** Die Filter als Anhang für Adressen, mit `?`, oder leer. */
export function filterQuery(filter: GameFilter): string {
	const params = new URLSearchParams();
	if (filter.text) params.set('q', filter.text);
	if (filter.players) params.set('personen', String(filter.players));
	if (filter.minutes) params.set('zeit', String(filter.minutes));
	if (filter.main) params.set('ort', 'haupt');
	const query = params.toString();
	return query && `?${query}`;
}
