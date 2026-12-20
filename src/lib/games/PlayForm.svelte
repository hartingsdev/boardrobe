<!-- Form for logging and changing a play; checks nothing itself, the domain logic does that. -->
<script module lang="ts">
	import type { PlayFormValues } from '#lib/games/play-form.js';

	/** The inputs along with whether the location was chosen by hand. */
	export type PlayDraft = PlayFormValues & { placeChosen: boolean };
	/** Name of the draft when changing a play. */
	export const EDIT_DRAFT = 'edit-play';
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { ActionResult } from '$app/forms';
	import { OUTCOME_LABELS, REASON_LABELS } from '#lib/games/format.js';
	import { adoptNames, ELSEWHERE, isUnchanged, KEEP, playValues } from '#lib/games/play-form.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import { OUTCOME_REASONS, OUTCOMES, type Outcome, type Play } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	interface Props {
		/** The game already chosen when logging. */
		gameId?: number;
		/** Number of the game currently chosen. */
		chosen?: number;
		/** The play being changed. */
		play?: Play;
		games: {
			id: number;
			title: string;
			locationId: number | null;
			expansions: { id: number; name: string }[];
		}[];
		locations: { id: number; name: string }[];
		/** Other places where something was played before, as suggestions. */
		places: string[];
		/** In the order in which they are offered. */
		players: { id: number; name: string }[];
		/** Today as `YYYY-MM-DD`: default and latest day. */
		today: string;
		action?: string;
		/** Notice above the form; `restored` says whether a draft is in it. */
		notice?: (restored: boolean) => string;
		/** After success, with the inputs. */
		done: (result: ActionResult, draft: PlayDraft) => Promise<void>;
		/** Whether something has been entered that closing would lose. */
		changed?: boolean;
		cancel: () => void;
	}

	let {
		gameId,
		chosen = $bindable(),
		play,
		games,
		locations,
		places,
		players,
		today,
		action,
		notice,
		done,
		cancel,
		changed = $bindable(false)
	}: Props = $props();

	const locationOf = (id: string) => {
		const location = games.find((game) => String(game.id) === id)?.locationId;
		return location == null ? '' : String(location);
	};
	const initial = (): PlayFormValues => {
		if (play) return playValues(play);
		const id = gameId === undefined ? '' : String(gameId);
		return {
			gameId: id,
			playedOn: today,
			locationId: locationOf(id),
			place: '',
			playerIds: [],
			named: [],
			guests: 0,
			expansionIds: [],
			pending: '',
			note: '',
			outcome: '',
			outcomeReasons: [],
			requestId: ''
		};
	};

	const uid = $props.id();
	let current = $state(untrack(initial));
	/** Until it is chosen by hand, the location follows the game. */
	let placeChosen = $state(untrack(() => play !== undefined));
	let restored = $state(false);
	let announcement = $state('');

	const sender = new Sender();
	const snapshot = (): PlayDraft => $state.snapshot({ ...current, placeChosen });
	/** The option that belongs to this location; one deleted in the meantime no longer exists. */
	const placeOption = (id: string) => {
		if (id === '' || id === KEEP || id === ELSEWHERE) return id;
		if (play?.locationId != null && id === String(play.locationId)) return KEEP;
		if (locations.some((location) => String(location.id) === id)) return id;
		return play ? initial().locationId : '';
	};
	const draft = keepDraft(
		untrack(() => (play ? EDIT_DRAFT : 'play')),
		snapshot,
		({ placeChosen: own, ...values }: PlayDraft) => {
			current = {
				...values,
				// A draft from an older version does not know these.
				expansionIds: values.expansionIds ?? [],
				place: values.place ?? '',
				outcome: values.outcome ?? '',
				outcomeReasons: values.outcomeReasons ?? [],
				guests: values.guests ?? 0,
				...adoptNames({ ...values, named: values.named ?? [] }, [], players),
				locationId: placeOption(values.locationId)
			};
			placeChosen = own;
			restored = true;
		}
	);
	onMount(() => {
		// After `keepDraft`: a draft brings its own id. `randomUUID` only exists over https.
		if (play || current.requestId) return;
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		current.requestId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	});

	const untouched = untrack(initial);
	$effect(() => {
		changed = !isUnchanged(current, untouched);
	});
	$effect(() => {
		chosen = Number(current.gameId);
	});

	/** What the chosen game offers. */
	const expansions = $derived(games.find(({ id }) => String(id) === current.gameId)?.expansions ?? []);

	const fields = ['gameId', 'playedOn', 'locationId', 'locationName', 'playerIds', 'newPlayers', 'guests', 'outcome', 'outcomeReasons', 'note'];
	const general = $derived(sender.problem && !sender.at(...fields, ...(expansions.length ? ['expansionIds'] : [])) ? sender.problem.message : null);

	function addGuest() {
		const name = current.pending.trim();
		if (!name) return;
		Object.assign(current, adoptNames(current, [name], players));
		current.pending = '';
		announcement = `${name} added.`;
	}
	const count = (step: number) => (current.guests = Math.max(0, current.guests + step));
	const choose = (id: number, on: boolean) =>
		(current.playerIds = on ? [...current.playerIds, id] : current.playerIds.filter((other) => other !== id));
	/** One answer at most; pressing it again removes it. The reasons belong only to the answer they were given for. */
	function answer(outcome: Outcome, on: boolean) {
		current.outcome = on ? outcome : '';
		current.outcomeReasons = [];
	}
	const outcomeError = $derived(sender.at('outcome', 'outcomeReasons'));
</script>

<form
	method="POST"
	{action}
	use:enhance={(input) => {
		restored = false;
		return sender.send((result) => done(result, snapshot()), draft)(input);
	}}
>
	{#if general}<p class="general" role="alert">{general}</p>{/if}
	{#if notice}<p role="status">{notice(restored)}</p>{:else if restored}<p role="status">{KEPT}</p>{/if}
	{#if !play}<input type="hidden" name="requestId" value={current.requestId} />{/if}

	<Field label="Game" error={sender.at('gameId')}>
		{#snippet children(control)}
			<select
				name="gameId"
				bind:value={current.gameId}
				onchange={() => {
					current.expansionIds = [];
					if (!placeChosen) current.locationId = locationOf(current.gameId);
				}}
				{...control}
			>
				{#if !current.gameId}<option value="">Choose a game</option>{/if}
				{#each games as { id, title } (id)}<option value={String(id)}>{title}</option>{/each}
			</select>
		{/snippet}
	</Field>

	{#if expansions.length}
		<fieldset aria-describedby={sender.at('expansionIds') ? `${uid}-expansions-error` : undefined}>
			<legend>Which expansions? <span>(optional)</span></legend>
			<div class="chips">
				{#each expansions as { id, name } (id)}
					<Toggle
						label={name}
						name="expansionIds"
						value={id}
						bind:pressed={() => current.expansionIds.includes(id),
						(on) =>
							(current.expansionIds = on
								? [...current.expansionIds, id]
								: current.expansionIds.filter((other) => other !== id))}
					/>
				{/each}
			</div>
			{#if sender.at('expansionIds')}
				<p class="general" id="{uid}-expansions-error" role="alert">{sender.at('expansionIds')}</p>
			{/if}
		</fieldset>
	{/if}

	<div class="pair">
		<Field label="Date" error={sender.at('playedOn')}>
			{#snippet children(control)}
				<input type="date" name="playedOn" max={today} required bind:value={current.playedOn} {...control} />
			{/snippet}
		</Field>

		<Field label="Location" error={sender.at('locationId')}>
			{#snippet children(control)}
				<select
					name="locationId"
					bind:value={current.locationId}
					onchange={() => (placeChosen = true)}
					{...control}
				>
					{#if play?.locationName && !locations.some(({ id }) => id === play.locationId)}
						<option value={KEEP}>{play.locationName}</option>
					{/if}
					{#each locations as { id, name } (id)}
						<option value={play && id === play.locationId ? KEEP : String(id)}>{name}</option>
					{/each}
					<option value={ELSEWHERE}>Somewhere else …</option>
					<option value="">No location</option>
				</select>
			{/snippet}
		</Field>
	</div>
	{#if current.locationId === ELSEWHERE}
		<Field label="Where?" hint="For a game you took along, for example “At Alex’s”." error={sender.at('locationName')}>
			{#snippet children(control)}
				<input name="locationName" maxlength="200" list="{uid}-places" bind:value={current.place} {...control} />
			{/snippet}
		</Field>
		<datalist id="{uid}-places">
			{#each places as place (place)}<option value={place}></option>{/each}
		</datalist>
	{/if}

	<fieldset>
		<legend>Who played? <span>(optional)</span></legend>
		{#if players.length}
			<div class="chips">
				{#each players as { id, name } (id)}
					<Toggle
						label={name}
						name="playerIds"
						value={id}
						bind:pressed={() => current.playerIds.includes(id), (on) => choose(id, on)}
					/>
				{/each}
			</div>
		{/if}
		<p class="visually-hidden" aria-live="polite">{announcement}</p>

		<div class="guests" role="group" aria-labelledby="{uid}-guests">
			<div class="stepper">
				<span id="{uid}-guests">Guests <small>only for this play</small></span>
				<Button aria-label="One guest fewer" disabled={current.guests === 0} onclick={() => count(-1)}>−</Button>
				<output aria-live="polite" aria-label="Guests without a name">{current.guests}</output>
				<Button aria-label="One guest more" disabled={current.guests >= 49} onclick={() => count(1)}>+</Button>
				<input type="hidden" name="guestCount" value={current.guests} />
			</div>
			{#if current.named.length}
				<ul>
					{#each current.named as guest (guest.name)}
						<li>
							<Toggle
								label={guest.name}
								name={guest.regular ? 'newPlayers' : 'guests'}
								value={guest.name}
								bind:pressed={guest.on}
							/>
							{#if guest.on}
								<label>
									<input type="checkbox" aria-label="{guest.name} plays regularly" bind:checked={guest.regular} />
									Plays regularly
								</label>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			<div class="add">
				<!-- A name still in the field goes along too. -->
				<Field label="Guest with a name" error={sender.at('playerIds', 'newPlayers', 'guests')}>
					{#snippet children(control)}
						<input
							name="guests"
							autocomplete="off"
							maxlength="200"
							bind:value={current.pending}
							onkeydown={(event) => {
								if (event.key !== 'Enter' || event.isComposing || !current.pending.trim()) return;
								event.preventDefault();
								addGuest();
							}}
							{...control}
						/>
					{/snippet}
				</Field>
				<Button onclick={addGuest}>Add</Button>
			</div>
		</div>
	</fieldset>

	<fieldset aria-describedby={outcomeError ? `${uid}-outcome-error` : undefined}>
		<legend>How was it today? <span>(optional)</span></legend>
		<div class="chips">
			{#each OUTCOMES as outcome (outcome)}
				<Toggle
					label={OUTCOME_LABELS[outcome]}
					name="outcome"
					value={outcome}
					bind:pressed={() => current.outcome === outcome, (on) => answer(outcome, on)}
				/>
			{/each}
		</div>
		{#if current.outcome === 'didnt_fit'}
			<fieldset>
				<legend>What was it? <span>(optional)</span></legend>
				<div class="chips">
					{#each OUTCOME_REASONS as reason (reason)}
						<Toggle
							label={REASON_LABELS[reason]}
							name="outcomeReasons"
							value={reason}
							bind:pressed={() => current.outcomeReasons.includes(reason),
							(on) =>
								(current.outcomeReasons = on
									? [...current.outcomeReasons, reason]
									: current.outcomeReasons.filter((other) => other !== reason))}
						/>
					{/each}
				</div>
			</fieldset>
		{/if}
		{#if outcomeError}<p class="general" id="{uid}-outcome-error" role="alert">{outcomeError}</p>{/if}
	</fieldset>

	<Field label="Note (optional)" error={sender.at('note')}>
		{#snippet children(control)}
			<textarea name="note" rows="2" bind:value={current.note} {...control}></textarea>
		{/snippet}
	</Field>

	<div class="buttons">
		<Button type="submit" variant="primary" disabled={sender.busy}>
			{play ? 'Save' : 'Log a play'}
		</Button>
		<Button onclick={cancel}>Cancel</Button>
	</div>
</form>

<style>
	form {
		display: grid;
		gap: var(--s-field);
	}
	.pair {
		display: grid;
		gap: var(--s-field);
	}
	.general {
		color: var(--danger);
		font-weight: 600;
	}
	fieldset {
		display: grid;
		gap: var(--s3);
		min-width: 0;
		padding: 0;
		border: 0;
	}
	legend {
		margin-bottom: var(--s2);
		padding: 0;
		font-weight: 650;
	}
	legend span {
		color: var(--muted);
		font-weight: 400;
	}
	.chips,
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	/* Stays visible in the sheet: logging should work without scrolling. */
	.buttons {
		position: sticky;
		bottom: 0;
		padding-block: var(--s3) 0;
		background: var(--bg);
		/* Also covers the bottom padding of the sheet, below which fields would otherwise show through. */
		box-shadow: 0 calc(var(--s5) + env(safe-area-inset-bottom)) var(--bg);
	}
	/* Both fit in one row even at 320 px. */
	.buttons > :global(.button) {
		padding-inline: var(--s4);
	}
	.buttons > :global([type='submit']) {
		flex: 1;
	}
	.guests {
		display: grid;
		gap: var(--s3);
	}
	.stepper {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.stepper span {
		flex: 1;
		min-width: 0;
		font-weight: 650;
	}
	.stepper small {
		display: block;
		color: var(--muted);
		font-size: var(--text-small);
		font-weight: 400;
	}
	.stepper > :global(.button) {
		width: var(--control);
		padding: 0;
		font-size: var(--text-big);
		line-height: 1;
	}
	output {
		min-width: 2ch;
		font-size: var(--text-strong);
		font-weight: 650;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	ul {
		display: grid;
		gap: var(--s2);
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--s4);
	}
	.add {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--s2);
		align-items: end;
	}

	@media (min-width: 720px) {
		.pair {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}
</style>
