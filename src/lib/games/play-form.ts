// Übersetzt zwischen dem Formular für Partien und `PlayInput`. Läuft auch im Browser.
import { textKey, type Play, type PlayInput } from '#lib/games/types.js';

/** Auswahl „Standort bleibt, wie er gespeichert ist“, auch wenn es ihn nicht mehr gibt. */
export const KEEP = 'bleibt';

export interface NewPlayer {
	name: string;
	on: boolean;
}

/** Was im Formular steht. */
export interface PlayFormValues {
	gameId: string;
	playedOn: string;
	/** Nummer, leer für keinen oder `KEEP`. */
	locationId: string;
	playerIds: number[];
	newPlayers: NewPlayer[];
	/** Name im Feld für neue Mitspieler, noch nicht hinzugefügt. */
	pending: string;
	note: string;
	/** Nur beim Eintragen. */
	requestId: string;
}

/** Die Werte einer gespeicherten Partie für das Formular. */
export function playValues(play: Play): PlayFormValues {
	return {
		gameId: String(play.game.id),
		playedOn: play.playedOn,
		locationId: play.locationId === null && play.locationName === null ? '' : KEEP,
		playerIds: play.players.map(({ id }) => id),
		newPlayers: [],
		pending: '',
		note: play.note ?? '',
		requestId: ''
	};
}

/** Die Eingaben für die Domäne, die sie prüft; ein unveränderter Standort fehlt darin. */
export function playFromForm(data: FormData): PlayInput {
	const text = (name: string) => String(data.get(name) ?? '');
	const number = (value: unknown) => (/^\d+$/.test(String(value)) ? Number(value) : NaN);
	const location = text('locationId');
	const requestId = text('requestId');
	return {
		gameId: number(text('gameId')),
		playedOn: text('playedOn'),
		...(location !== KEEP && { locationId: location === '' ? null : number(location) }),
		playerIds: data.getAll('playerIds').map(number),
		newPlayers: data
			.getAll('newPlayers')
			.map((name) => String(name).trim())
			.filter(Boolean),
		// Formulare senden Zeilenumbrüche als CRLF.
		note: text('note').replace(/\r\n/g, '\n').trim() || null,
		...(requestId && { requestId })
	};
}

/**
 * Entspricht die gespeicherte Partie dieser Eingabe? Nach einer verlorenen Antwort liefert dieselbe
 * `requestId` die alte Partie; wurde vor dem Wiederholen etwas geändert, fehlt es dort.
 */
export function isStoredAs(play: Play, input: PlayInput): boolean {
	const ids = new Set(input.playerIds);
	const names = new Set((input.newPlayers ?? []).map(textKey));
	const storedIds = new Set(play.players.map(({ id }) => id));
	const storedNames = new Set(play.players.map(({ name }) => textKey(name)));
	return (
		play.game.id === input.gameId &&
		(input.playedOn === undefined || play.playedOn === input.playedOn) &&
		(input.locationId === undefined || play.locationId === input.locationId) &&
		play.note === (input.note ?? null) &&
		play.players.every(({ id, name }) => ids.has(id) || names.has(textKey(name))) &&
		[...ids].every((id) => storedIds.has(id)) &&
		[...names].every((name) => storedNames.has(name))
	);
}

/**
 * Nimmt Namen in die Auswahl auf: bekannte Mitspieler werden ausgewählt, andere als neu geführt, jeder
 * Name einmal. Neue, die es inzwischen gibt, werden ebenfalls zu bekannten.
 */
export function adoptNames(
	values: Pick<PlayFormValues, 'playerIds' | 'newPlayers'>,
	names: string[],
	players: { id: number; name: string }[]
): Pick<PlayFormValues, 'playerIds' | 'newPlayers'> {
	const known = new Map(players.map(({ id, name }) => [textKey(name), id]));
	const ids = new Set(values.playerIds);
	const added = new Map<string, NewPlayer>();
	for (const entry of [...values.newPlayers, ...names.map((name) => ({ name: name.trim(), on: true }))]) {
		const key = textKey(entry.name);
		const id = known.get(key);
		if (id === undefined) {
			if (key) added.set(key, { name: added.get(key)?.name ?? entry.name, on: entry.on });
		} else if (entry.on) ids.add(id);
	}
	return { playerIds: [...ids], newPlayers: [...added.values()] };
}

/** Steht im Formular noch dasselbe? Die Kennung und abgewählte neue Namen zählen nicht. */
export function isUnchanged(values: PlayFormValues, initial: PlayFormValues): boolean {
	const essence = (form: PlayFormValues) =>
		JSON.stringify([
			form.gameId,
			form.playedOn,
			form.locationId,
			[...form.playerIds].sort((a, b) => a - b),
			form.newPlayers.filter(({ on }) => on).map(({ name }) => name),
			form.pending.trim(),
			form.note
		]);
	return essence(values) === essence(initial);
}
