// Translates between the form for plays and `PlayInput`. Also runs in the browser.
import { textKey, type Game, type Outcome, type OutcomeReason, type Play, type PlayInput } from '#lib/shared/types.js';

/** The option “location stays as it is saved”, even if it no longer exists. */
export const KEEP = 'keep';
/** The option for a place that is not one of the locations; its name is in a field of its own. */
export const ELSEWHERE = 'elsewhere';

/** Somebody at the table. */
export interface Seat {
	/** `null` for somebody who is not on the list of players. */
	id: number | null;
	name: string;
	/** Not on the list yet, but put on it when saving; everybody else without an id is a guest of this play. */
	join: boolean;
	/** Won this play; gone together with the person. Only counts if the form asks who won. */
	won: boolean;
}

/** What is in the form. */
export interface PlayFormValues {
	gameId: string;
	playedOn: string;
	/** Number, empty for none, `KEEP` or `ELSEWHERE`. */
	locationId: string;
	/** The place for `ELSEWHERE`. */
	place: string;
	/** Who played, in the order in which they were added. */
	company: Seat[];
	/** The expansions used; they belong to the chosen game. */
	expansionIds: number[];
	/** Name in the field, not added yet. */
	pending: string;
	note: string;
	/** How the play went; empty for no answer. */
	outcome: Outcome | '';
	/** Only with `didnt_fit`. */
	outcomeReasons: OutcomeReason[];
	/** Won or lost together; only counts if the form asks for that. */
	won: 'yes' | 'no' | '';
	/** Only when logging. */
	requestId: string;
}

/**
 * Does the form ask “Did you win?” instead of “Who won?”? That depends on the mode of the chosen game. A result
 * that was already recorded for it keeps its own question, so that saving does not lose it after the mode changed.
 */
export function asksTogether(game?: Pick<Game, 'id' | 'mode'>, play?: Play): boolean {
	if (play && play.game.id === game?.id) {
		if (play.won !== null) return true;
		if (play.winners.length > 0) return false;
	}
	return game?.mode === 'cooperative';
}

/** The values of a saved play for the form. */
export function playValues(play: Play): PlayFormValues {
	const winners = new Set(play.winners.map(textKey));
	const won = (name: string) => winners.has(textKey(name));
	return {
		gameId: String(play.game.id),
		playedOn: play.playedOn,
		locationId: play.locationId === null && play.locationName === null ? '' : KEEP,
		place: '',
		company: [
			...play.players.map(({ id, name }) => ({ id, name, join: false, won: won(name) })),
			...play.guests.map(({ name }) => ({ id: null, name, join: false, won: won(name) }))
		],
		// One that has been deleted since can no longer be chosen; the play keeps its name.
		expansionIds: play.expansions.flatMap(({ id }) => (id === null ? [] : [id])),
		pending: '',
		note: play.note ?? '',
		outcome: play.outcome ?? '',
		outcomeReasons: play.outcomeReasons,
		won: play.won === null ? '' : play.won ? 'yes' : 'no',
		requestId: ''
	};
}

/** The inputs for the domain, which checks them; an unchanged location is left out. */
export function playFromForm(data: FormData): PlayInput {
	const text = (name: string) => String(data.get(name) ?? '');
	const number = (value: unknown) => (/^\d+$/.test(String(value)) ? Number(value) : NaN);
	const names = (field: string) =>
		data
			.getAll(field)
			.map((name) => String(name).trim())
			.filter(Boolean);
	const location = text('locationId');
	const requestId = text('requestId');
	const won = text('won');
	return {
		gameId: number(text('gameId')),
		playedOn: text('playedOn'),
		...(location === ELSEWHERE
			? { locationName: text('locationName').trim() }
			: location !== KEEP && { locationId: location === '' ? null : number(location) }),
		playerIds: data.getAll('playerIds').map(number),
		newPlayers: names('newPlayers'),
		guests: names('guests'),
		expansionIds: data.getAll('expansionIds').map(number),
		// Forms send line breaks as CRLF.
		note: text('note').replace(/\r\n/g, '\n').trim() || null,
		outcome: (text('outcome') as Outcome) || null,
		outcomeReasons: data.getAll('outcomeReasons') as OutcomeReason[],
		winners: names('winners'),
		won: won === '' ? null : won === 'yes',
		...(requestId && { requestId })
	};
}

/**
 * Does the saved play match this input? After a lost response the same `requestId` returns the old
 * play; if something was changed before retrying, it is missing there.
 */
export function isStoredAs(play: Play, input: PlayInput): boolean {
	const ids = new Set(input.playerIds);
	// A guest whose name belongs to a player is stored as that player.
	const names = new Set([...(input.newPlayers ?? []), ...(input.guests ?? [])].map(textKey));
	const expansions = new Set(input.expansionIds);
	const storedExpansions = new Set(play.expansions.flatMap(({ id }) => (id === null ? [] : [id])));
	const reasons = new Set(input.outcomeReasons);
	const winners = new Set(input.winners?.map(textKey));
	const storedIds = new Set(play.players.map(({ id }) => id));
	const storedNames = new Set([...play.players, ...play.guests].map(({ name }) => textKey(name)));
	return (
		play.game.id === input.gameId &&
		(input.playedOn === undefined || play.playedOn === input.playedOn) &&
		(input.locationId === undefined || play.locationId === input.locationId) &&
		(input.locationName === undefined || textKey(play.locationName ?? '') === textKey(input.locationName)) &&
		play.note === (input.note ?? null) &&
		play.outcome === (input.outcome ?? null) &&
		reasons.size === play.outcomeReasons.length &&
		play.outcomeReasons.every((reason) => reasons.has(reason)) &&
		play.won === (input.won ?? null) &&
		winners.size === play.winners.length &&
		play.winners.every((name) => winners.has(textKey(name))) &&
		play.players.every(({ id, name }) => ids.has(id) || names.has(textKey(name))) &&
		play.guests.every(({ name }) => names.has(textKey(name))) &&
		[...ids].every((id) => storedIds.has(id)) &&
		[...names].every((name) => storedNames.has(name)) &&
		expansions.size === storedExpansions.size &&
		[...expansions].every((id) => storedExpansions.has(id))
	);
}

/**
 * Seats the people with these names, each once: whoever is in `players` as that player, somebody who was
 * there `before` unchanged, and everybody else as a guest. Whoever had won `before` still has.
 */
export function seat(names: string[], before: Seat[], players: { id: number; name: string }[]): Seat[] {
	const seats = new Map<string, Seat>();
	// Looked up by key: with hundreds of people at the table, a search through both lists per name is noticeable.
	// Of two with the same key the first counts: a map keeps what was put in last.
	const byName = <T extends { name: string }>(people: T[]) =>
		new Map([...people].reverse().map((one) => [textKey(one.name), one]));
	const listed = byName(players);
	const seated = byName(before);
	for (const name of names) {
		const key = textKey(name);
		if (!key || seats.has(key)) continue;
		const player = listed.get(key);
		const known = seated.get(key);
		seats.set(
			key,
			player
				? { id: player.id, name: player.name, join: false, won: known?.won ?? false }
				: (known ?? { id: null, name: name.trim(), join: false, won: false })
		);
	}
	return [...seats.values()];
}

/** The inputs with the name still in the field at the table, as the server takes them. */
export function seatPending(values: PlayFormValues, players: { id: number; name: string }[]): PlayFormValues {
	if (!values.pending.trim()) return values;
	const names = [...values.company.map(({ name }) => name), values.pending];
	return { ...values, company: seat(names, values.company, players), pending: '' };
}

/** The same people with what is known now: a player who was renamed or deleted since, or a guest who is on the list by now. */
export function reseat(company: Seat[], players: { id: number; name: string }[]): Seat[] {
	const current = company.flatMap((one) => {
		if (one.id === null) return [one];
		const player = players.find(({ id }) => id === one.id);
		return player ? [{ ...one, name: player.name }] : [];
	});
	return seat(current.map(({ name }) => name), current, players);
}

/** Is the form still the same? The request id and the order of the people do not count. */
export function isUnchanged(values: PlayFormValues, initial: PlayFormValues): boolean {
	const essence = (form: PlayFormValues) =>
		JSON.stringify([
			form.gameId,
			form.playedOn,
			form.locationId,
			form.locationId === ELSEWHERE ? form.place.trim() : '',
			form.company.map(({ id, name, join, won }) => JSON.stringify([id ?? textKey(name), join, won])).sort(),
			[...form.expansionIds].sort((a, b) => a - b),
			form.pending.trim(),
			form.note,
			form.outcome,
			[...form.outcomeReasons].sort(),
			form.won
		]);
	return essence(values) === essence(initial);
}
