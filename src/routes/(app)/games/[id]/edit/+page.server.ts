import { redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { type GameFormValues, formValues, inputFromForm, keptEstimates, onTopOf, submittedValues } from '#lib/games/form.js';
import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { changeGame, getGame } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { allPlayers, listPlayers } from '#lib/server/domain/players.js';
import { gameRank } from '#lib/server/domain/stats.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

const text = z.string();
const names = z.array(text);
const numbers = z.array(z.number());
/** What the form was opened with. It comes from the browser, so it can be anything. */
const beforeSchema: z.ZodType<Partial<GameFormValues>> = z
	.object({
		title: text,
		locationIds: numbers,
		minPlayers: text,
		maxPlayers: text,
		bestPlayers: numbers,
		poorPlayers: numbers,
		minMinutes: text,
		maxMinutes: text,
		complexity: text,
		weight: text,
		categories: names,
		tags: names,
		mode: text,
		feel: names,
		setupMinutes: text,
		explainMinutes: text,
		explainers: names,
		description: text,
		edition: text,
		year: text,
		minAge: text,
		bggRating: text,
		bggUrl: text,
		rulesUrl: text,
		note: text,
		color: text,
		motif: text,
		playedBefore: text
	} satisfies Record<keyof GameFormValues, z.ZodType>)
	.partial();

/** The hidden field `before`; `null` if it is missing or not what the form sends. */
function openedWith(data: FormData): Partial<GameFormValues> | null {
	try {
		return beforeSchema.safeParse(JSON.parse(String(data.get('before')))).data ?? null;
	} catch {
		return null;
	}
}

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, owner } = session(locals);
	const game = orNotFound(locals, () => getGame(db, owner, gameId(locals, params.id)));
	// An archived game cannot be moved, so the form does not ask for it.
	return {
		game,
		/** With plays it can only be archived, without them deleted. */
		hasPlays: gameRank(db, owner, game.id) !== null,
		locations: game.archivedAt ? [] : listLocations(db, owner),
		categories: listLabels(CATEGORIES, db, owner).map(({ name }) => name),
		tags: listLabels(TAGS, db, owner).map(({ name }) => name),
		players: listPlayers(db, owner),
		/** Also those who were taken off the list: they can still explain the game. */
		everybody: allPlayers(db, owner)
	};
};

export const actions = {
	default: async ({ locals, params, request, url }) => {
		const { db, owner } = session(locals);
		const id = gameId(locals, params.id);
		const data = await request.formData();
		const before = openedWith(data);
		let merged = data;
		let stored: GameFormValues | undefined;
		try {
			changeGame(db, owner, id, (game) => {
				stored = formValues(game, allPlayers(db, owner), locals.texts.formats.decimal);
				merged = onTopOf(stored, before ?? {}, data);
				const input = inputFromForm(merged);
				return { ...input, estimated: keptEstimates(game, input) };
			});
		} catch (problem) {
			// The error is about the merged values, so the form has to show them. From here on it starts from what is
			// stored now; without a usable starting point it stays without one.
			return failed(locals, problem, {
				values: submittedValues(merged),
				before: before && stored ? JSON.stringify(stored) : undefined
			});
		}
		redirect(303, `/games/${id}${queryWithoutAction(url)}`);
	}
} satisfies Actions;
