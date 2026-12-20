// Translates between the form for plays and `PlayInput`. Also runs in the browser.
import { textKey, type Outcome, type OutcomeReason, type Play, type PlayInput } from '#lib/games/types.js';

/** The option “location stays as it is saved”, even if it no longer exists. */
export const KEEP = 'keep';
/** The option for a place that is not one of the locations; its name is in a field of its own. */
export const ELSEWHERE = 'elsewhere';

/** Somebody with a name who is not on the list of players. */
export interface NamedGuest {
	name: string;
	on: boolean;
	/** Becomes a regular player on saving. */
	regular: boolean;
}

/** What is in the form. */
export interface PlayFormValues {
	gameId: string;
	playedOn: string;
	/** Number, empty for none, `KEEP` or `ELSEWHERE`. */
	locationId: string;
	/** The place for `ELSEWHERE`. */
	place: string;
	playerIds: number[];
	named: NamedGuest[];
	/** Number of guests without a name. */
	guests: number;
	/** The expansions used; they belong to the chosen game. */
	expansionIds: number[];
	/** Name in the field for guests, not added yet. */
	pending: string;
	note: string;
	/** How the play went; empty for no answer. */
	outcome: Outcome | '';
	/** Only with `didnt_fit`. */
	outcomeReasons: OutcomeReason[];
	/** Only when logging. */
	requestId: string;
}

/** The values of a saved play for the form. */
export function playValues(play: Play): PlayFormValues {
	return {
		gameId: String(play.game.id),
		playedOn: play.playedOn,
		locationId: play.locationId === null && play.locationName === null ? '' : KEEP,
		place: '',
		playerIds: play.players.map(({ id }) => id),
		named: play.guests.flatMap(({ name }) => (name === null ? [] : [{ name, on: true, regular: false }])),
		guests: play.guests.filter(({ name }) => name === null).length,
		// One that has been deleted since can no longer be chosen; the play keeps its name.
		expansionIds: play.expansions.flatMap(({ id }) => (id === null ? [] : [id])),
		pending: '',
		note: play.note ?? '',
		outcome: play.outcome ?? '',
		outcomeReasons: play.outcomeReasons,
		requestId: ''
	};
}

/** The inputs for the domain, which checks them; an unchanged location is left out. */
export function playFromForm(data: FormData): PlayInput {
	const text = (name: string) => String(data.get(name) ?? '');
	const number = (value: unknown) => (/^\d+$/.test(String(value)) ? Number(value) : NaN);
	const location = text('locationId');
	const requestId = text('requestId');
	return {
		gameId: number(text('gameId')),
		playedOn: text('playedOn'),
		...(location === ELSEWHERE
			? { locationName: text('locationName').trim() }
			: location !== KEEP && { locationId: location === '' ? null : number(location) }),
		playerIds: data.getAll('playerIds').map(number),
		newPlayers: data
			.getAll('newPlayers')
			.map((name) => String(name).trim())
			.filter(Boolean),
		guests: [
			...data
				.getAll('guests')
				.map((name) => String(name).trim())
				.filter(Boolean),
			...Array.from({ length: Math.min(number(text('guestCount') || '0') || 0, 99) }, () => null)
		],
		expansionIds: data.getAll('expansionIds').map(number),
		// Forms send line breaks as CRLF.
		note: text('note').replace(/\r\n/g, '\n').trim() || null,
		outcome: (text('outcome') as Outcome) || null,
		outcomeReasons: data.getAll('outcomeReasons') as OutcomeReason[],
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
	const guests = input.guests ?? [];
	const names = new Set([...(input.newPlayers ?? []), ...guests.filter((name) => name !== null)].map(textKey));
	const nameless = (list: (string | null)[]) => list.filter((name) => name === null).length;
	const expansions = new Set(input.expansionIds);
	const storedExpansions = new Set(play.expansions.flatMap(({ id }) => (id === null ? [] : [id])));
	const reasons = new Set(input.outcomeReasons);
	const storedIds = new Set(play.players.map(({ id }) => id));
	const storedGuests = play.guests.map(({ name }) => name);
	const storedNames = new Set(
		[...play.players.map(({ name }) => name), ...storedGuests.filter((name) => name !== null)].map(textKey)
	);
	return (
		play.game.id === input.gameId &&
		(input.playedOn === undefined || play.playedOn === input.playedOn) &&
		(input.locationId === undefined || play.locationId === input.locationId) &&
		(input.locationName === undefined || textKey(play.locationName ?? '') === textKey(input.locationName)) &&
		play.note === (input.note ?? null) &&
		play.outcome === (input.outcome ?? null) &&
		reasons.size === play.outcomeReasons.length &&
		play.outcomeReasons.every((reason) => reasons.has(reason)) &&
		play.players.every(({ id, name }) => ids.has(id) || names.has(textKey(name))) &&
		nameless(storedGuests) === nameless(guests) &&
		storedGuests.every((name) => name === null || names.has(textKey(name))) &&
		[...ids].every((id) => storedIds.has(id)) &&
		[...names].every((name) => storedNames.has(name)) &&
		expansions.size === storedExpansions.size &&
		[...expansions].every((id) => storedExpansions.has(id))
	);
}

/**
 * Takes names into the selection: known players are selected, others are kept as guests, each name
 * once. Guests who are on the list by now become players too.
 */
export function adoptNames(
	values: Pick<PlayFormValues, 'playerIds' | 'named'>,
	names: string[],
	players: { id: number; name: string }[]
): Pick<PlayFormValues, 'playerIds' | 'named'> {
	const known = new Map(players.map(({ id, name }) => [textKey(name), id]));
	const ids = new Set(values.playerIds);
	const added = new Map<string, NamedGuest>();
	for (const entry of [
		...values.named,
		...names.map((name) => ({ name: name.trim(), on: true, regular: false }))
	]) {
		const key = textKey(entry.name);
		const id = known.get(key);
		if (id === undefined) {
			const before = added.get(key);
			if (key) added.set(key, { ...entry, name: before?.name ?? entry.name, regular: before?.regular ?? entry.regular });
		} else if (entry.on) ids.add(id);
	}
	return { playerIds: [...ids], named: [...added.values()] };
}

/** Is the form still the same? The request id and deselected new names do not count. */
export function isUnchanged(values: PlayFormValues, initial: PlayFormValues): boolean {
	const essence = (form: PlayFormValues) =>
		JSON.stringify([
			form.gameId,
			form.playedOn,
			form.locationId,
			form.locationId === ELSEWHERE ? form.place.trim() : '',
			[...form.playerIds].sort((a, b) => a - b),
			form.named.filter(({ on }) => on).map(({ name, regular }) => [name, regular]),
			form.guests,
			[...form.expansionIds].sort((a, b) => a - b),
			form.pending.trim(),
			form.note,
			form.outcome,
			[...form.outcomeReasons].sort()
		]);
	return essence(values) === essence(initial);
}
