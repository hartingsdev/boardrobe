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
	import { asksTogether, ELSEWHERE, isUnchanged, KEEP, playValues, reseat, seat, seatPending } from '#lib/games/play-form.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft } from '#lib/games/submit.js';
	import { OUTCOME_REASONS, OUTCOMES, type Mode, type Outcome, type Play } from '#lib/shared/types.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import TokenField from '#lib/ui/TokenField.svelte';

	const t = useTexts();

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
			mode: Mode | null;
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
		/** After success, with the inputs. `left`: the form is no longer there, so the page must stay as it is. */
		done: (result: ActionResult, draft: PlayDraft, left: boolean) => Promise<void>;
		/** Whether something has been entered that closing would lose. */
		changed?: boolean;
		/** Whether exactly this is being sent. */
		onItsWay?: boolean;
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
		changed = $bindable(false),
		onItsWay = $bindable(false)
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
			company: [],
			expansionIds: [],
			pending: '',
			note: '',
			outcome: '',
			outcomeReasons: [],
			won: '',
			requestId: ''
		};
	};

	const uid = $props.id();
	let current = $state(untrack(initial));
	/** Until it is chosen by hand, the location follows the game. */
	let placeChosen = $state(untrack(() => play !== undefined));
	let restored = $state(false);

	const sender = new Sender(t);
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
				won: values.won ?? '',
				company: reseat(values.company ?? [], players),
				locationId: placeOption(values.locationId)
			};
			placeChosen = own;
			restored = true;
		},
		{
			edits: untrack(() => !!play),
			// The id of the request and how the location was chosen are not part of the play.
			same: (one: PlayDraft, other: PlayDraft) => isUnchanged(seatPending(one, players), seatPending(other, players))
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
	/** What was sent last. */
	let sent = $state.raw<PlayDraft | null>(null);
	$effect(() => {
		// A name still in the field may have become an entry since; that changes nothing.
		onItsWay = sender.busy && sent !== null && isUnchanged(seatPending(current, players), seatPending(sent, players));
	});
	$effect(() => {
		chosen = Number(current.gameId);
	});

	const game = $derived(games.find(({ id }) => String(id) === current.gameId));
	/** What the chosen game offers. */
	const expansions = $derived(game?.expansions ?? []);
	const together = $derived(asksTogether(game, play));
	const asksResult = $derived(together || current.company.length > 0);

	const fields = ['gameId', 'playedOn', 'locationId', 'locationName', 'playerIds', 'newPlayers', 'guests', 'outcome', 'outcomeReasons', 'note'];
	/** Only while their question is there; otherwise the message stands above the buttons. */
	const asked = $derived([...(expansions.length ? ['expansionIds'] : []), ...(asksResult ? ['winners', 'won'] : [])]);
	const general = $derived(sender.elsewhere(...fields, ...asked));

	// Every chip asks for its person; with hundreds of them, searching the table each time is noticeable.
	const companions = $derived(new Map(current.company.map((one) => [one.name, one])));
	const companion = (name: string) => companions.get(name);
	/** One answer at most; pressing it again removes it. The reasons belong only to the answer they were given for. */
	function answer(outcome: Outcome, on: boolean) {
		current.outcome = on ? outcome : '';
		current.outcomeReasons = [];
	}
	const resultError = $derived(sender.at('winners', 'won'));
	const outcomeError = $derived(sender.at('outcome', 'outcomeReasons'));
</script>

<form
	method="POST"
	{action}
	{@attach sender.corrections}
	use:enhance={(input) => {
		restored = false;
		if (!sender.busy) sent = snapshot();
		return sender.send((result) => done(result, snapshot(), draft.left), draft)(input);
	}}
>
	{#if notice}<p role="status">{notice(restored)}</p>{:else if restored}<p role="status">{t.common.entriesKept}</p>{/if}
	{#if !play}<input type="hidden" name="requestId" value={current.requestId} />{/if}

	<Field label={t.playForm.game} error={sender.at('gameId')}>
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
				{#if !current.gameId}<option value="">{t.playForm.chooseGame}</option>{/if}
				{#each games as { id, title } (id)}<option value={String(id)}>{title}</option>{/each}
			</select>
		{/snippet}
	</Field>

	{#if expansions.length}
		<fieldset data-invalid={sender.at('expansionIds') ? 'expansionIds' : undefined} aria-describedby={sender.at('expansionIds') ? `${uid}-expansions-error` : undefined}>
			<legend>{t.playForm.expansions} <span>{t.common.optional}</span></legend>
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
		<Field label={t.playForm.date} error={sender.at('playedOn')}>
			{#snippet children(control)}
				<input type="date" name="playedOn" max={today} required bind:value={current.playedOn} {...control} />
			{/snippet}
		</Field>

		<Field label={t.common.location} error={sender.at('locationId')}>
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
					<option value={ELSEWHERE}>{t.playForm.elsewhere}</option>
					<option value="">{t.playForm.noLocation}</option>
				</select>
			{/snippet}
		</Field>
	</div>
	{#if current.locationId === ELSEWHERE}
		<Field label={t.playForm.place} hint={t.playForm.placeHint} error={sender.at('locationName')}>
			{#snippet children(control)}
				<input name="locationName" maxlength="200" list="{uid}-places" bind:value={current.place} {...control} />
			{/snippet}
		</Field>
		<datalist id="{uid}-places">
			{#each places as place (place)}<option value={place}></option>{/each}
		</datalist>
	{/if}

	<TokenField
		label={t.playForm.company}
		field={['playerIds', 'newPlayers', 'guests']}
		name="guests"
		options={players.map(({ name }) => name)}
		maxlength={200}
		hint={t.playForm.companyHint}
		error={sender.at('playerIds', 'newPlayers', 'guests')}
		several
		creations={[
			{ label: t.playForm.addGuest },
			{
				label: t.playForm.addPlayer,
				chosen: (name) => {
					const added = companion(name);
					if (added) added.join = true;
				}
			}
		]}
		added={(name) => {
			const one = companion(name);
			return !one || one.id !== null ? undefined : one.join ? t.playForm.playerAdded(name) : t.playForm.guestAdded(name);
		}}
		note={(name) => {
			const one = companion(name);
			return !one || one.id !== null ? undefined : one.join ? t.playForm.newPlayer : t.playForm.guest;
		}}
		sentAs={(name) => {
			const one = companion(name);
			if (one?.id != null) return { name: 'playerIds', value: one.id };
			return { name: one?.join ? 'newPlayers' : 'guests', value: name };
		}}
		bind:value={() => current.company.map(({ name }) => name),
		(names) => (current.company = seat(names, current.company, players))}
		bind:text={current.pending}
	/>

	{#if asksResult}
		<fieldset data-invalid={resultError ? ['winners', 'won'].join(' ') : undefined} aria-describedby={resultError ? `${uid}-result-error` : undefined}>
			<legend>{together ? t.playForm.askTogether : t.playForm.askWinners} <span>{t.common.optional}</span></legend>
			<div class="chips">
				{#if together}
					{#each [['yes', t.common.yes], ['no', t.common.no]] as const as [value, label] (value)}
						<Toggle
							{label}
							name="won"
							{value}
							bind:pressed={() => current.won === value, (on) => (current.won = on ? value : '')}
						/>
					{/each}
				{:else}
					{#each current.company as one (one.name)}
						<Toggle label={one.name} name="winners" value={one.name} bind:pressed={one.won} />
					{/each}
				{/if}
			</div>
			{#if resultError}<p class="general" id="{uid}-result-error" role="alert">{resultError}</p>{/if}
		</fieldset>
	{/if}

	<fieldset data-invalid={outcomeError ? ['outcome', 'outcomeReasons'].join(' ') : undefined} aria-describedby={outcomeError ? `${uid}-outcome-error` : undefined}>
		<legend>{t.playForm.askOutcome} <span>{t.common.optional}</span></legend>
		<div class="chips">
			{#each OUTCOMES as outcome (outcome)}
				<Toggle
					label={t.plays.outcome[outcome]}
					name="outcome"
					value={outcome}
					bind:pressed={() => current.outcome === outcome, (on) => answer(outcome, on)}
				/>
			{/each}
		</div>
		{#if current.outcome === 'didnt_fit'}
			<fieldset>
				<legend>{t.playForm.askReasons} <span>{t.common.optional}</span></legend>
				<div class="chips">
					{#each OUTCOME_REASONS as reason (reason)}
						<Toggle
							label={t.plays.reason[reason]}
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

	<Field label={t.playForm.note} error={sender.at('note')}>
		{#snippet children(control)}
			<textarea name="note" rows="2" bind:value={current.note} {...control}></textarea>
		{/snippet}
	</Field>

	<div class="buttons">
		{#if general}<div class="problem"><Problem text={general} /></div>{/if}
		<Button type="submit" variant="primary" busy={sender.busy}>
			{play ? t.common.save : t.diary.log}
		</Button>
		<Button onclick={cancel}>{t.common.cancel}</Button>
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
	.buttons > .problem {
		flex-basis: 100%;
	}
	/* Both fit in one row even at 320 px. */
	.buttons > :global(.button) {
		padding-inline: var(--s4);
	}
	.buttons > :global([type='submit']) {
		flex: 1;
	}

	@media (min-width: 720px) {
		.pair {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
	}
</style>
