<!-- Formular zum Eintragen und Ändern einer Partie; prüft nichts selbst, das tut die Fachlogik. -->
<script module lang="ts">
	import type { PlayFormValues } from '#lib/games/play-form.js';

	/** Eingaben samt der Angabe, ob der Standort selbst gewählt ist. */
	export type PlayDraft = PlayFormValues & { placeChosen: boolean };
	/** Name des Entwurfs beim Ändern einer Partie. */
	export const EDIT_DRAFT = 'partie-aendern';
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { ActionResult } from '$app/forms';
	import { adoptNames, isUnchanged, KEEP, playValues } from '#lib/games/play-form.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import type { Play } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	interface Props {
		/** Das schon gewählte Spiel beim Eintragen. */
		gameId?: number;
		/** Nummer des Spiels, das gerade gewählt ist. */
		chosen?: number;
		/** Die Partie, die geändert wird. */
		play?: Play;
		games: { id: number; title: string; locationId: number | null }[];
		locations: { id: number; name: string }[];
		/** In der Reihenfolge, in der sie zur Wahl stehen. */
		players: { id: number; name: string }[];
		/** Heute als `JJJJ-MM-TT`: Vorgabe und spätester Tag. */
		today: string;
		action?: string;
		/** Hinweis über dem Formular; `restored`, ob darin ein Entwurf steht. */
		notice?: (restored: boolean) => string;
		/** Nach Erfolg, mit den Eingaben. */
		done: (result: ActionResult, draft: PlayDraft) => Promise<void>;
		/** Ob etwas eingegeben ist, das beim Schließen verloren ginge. */
		changed?: boolean;
		cancel: () => void;
	}

	let {
		gameId,
		chosen = $bindable(),
		play,
		games,
		locations,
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
			playerIds: [],
			newPlayers: [],
			pending: '',
			note: '',
			requestId: ''
		};
	};

	let current = $state(untrack(initial));
	/** Bis zur eigenen Wahl folgt der Standort dem Spiel. */
	let placeChosen = $state(untrack(() => play !== undefined));
	let restored = $state(false);
	let announcement = $state('');

	const sender = new Sender();
	const snapshot = (): PlayDraft => $state.snapshot({ ...current, placeChosen });
	/** Die Auswahl, die zu diesem Standort gehört; einen inzwischen gelöschten gibt es nicht mehr. */
	const placeOption = (id: string) => {
		if (id === '' || id === KEEP) return id;
		if (play?.locationId != null && id === String(play.locationId)) return KEEP;
		if (locations.some((location) => String(location.id) === id)) return id;
		return play ? initial().locationId : '';
	};
	const draft = keepDraft(
		untrack(() => (play ? EDIT_DRAFT : 'partie')),
		snapshot,
		({ placeChosen: own, ...values }: PlayDraft) => {
			current = { ...values, ...adoptNames(values, [], players), locationId: placeOption(values.locationId) };
			placeChosen = own;
			restored = true;
		}
	);
	onMount(() => {
		// Nach `keepDraft`: Ein Entwurf bringt seine Kennung mit. `randomUUID` gibt es nur über https.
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

	const fields = ['gameId', 'playedOn', 'locationId', 'playerIds', 'newPlayers', 'note'];
	const general = $derived(sender.problem && !sender.at(...fields) ? sender.problem.message : null);

	function addPlayer() {
		const name = current.pending.trim();
		if (!name) return;
		Object.assign(current, adoptNames(current, [name], players));
		current.pending = '';
		announcement = `${name} ist dabei.`;
	}
	const choose = (id: number, on: boolean) =>
		(current.playerIds = on ? [...current.playerIds, id] : current.playerIds.filter((other) => other !== id));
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

	<Field label="Spiel" error={sender.at('gameId')}>
		{#snippet children(control)}
			<select
				name="gameId"
				bind:value={current.gameId}
				onchange={() => {
					if (!placeChosen) current.locationId = locationOf(current.gameId);
				}}
				{...control}
			>
				{#if !current.gameId}<option value="">Spiel wählen</option>{/if}
				{#each games as { id, title } (id)}<option value={String(id)}>{title}</option>{/each}
			</select>
		{/snippet}
	</Field>

	<div class="pair">
		<Field label="Datum" error={sender.at('playedOn')}>
			{#snippet children(control)}
				<input type="date" name="playedOn" max={today} required bind:value={current.playedOn} {...control} />
			{/snippet}
		</Field>

		<Field label="Standort" error={sender.at('locationId')}>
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
					<option value="">Ohne Standort</option>
				</select>
			{/snippet}
		</Field>
	</div>

	<fieldset>
		<legend>Wer war dabei? <span>(optional)</span></legend>
		{#if players.length || current.newPlayers.length}
			<div class="chips">
				{#each players as { id, name } (id)}
					<Toggle
						label={name}
						name="playerIds"
						value={id}
						bind:pressed={() => current.playerIds.includes(id), (on) => choose(id, on)}
					/>
				{/each}
				{#each current.newPlayers as player (player.name)}
					<Toggle label={player.name} name="newPlayers" value={player.name} bind:pressed={player.on} />
				{/each}
			</div>
		{/if}
		<p class="visually-hidden" aria-live="polite">{announcement}</p>
		<div class="add">
			<!-- Auch ein Name, der noch im Feld steht, geht mit. -->
			<Field label="Neuer Mitspieler" error={sender.at('playerIds', 'newPlayers')}>
				{#snippet children(control)}
					<input
						name="newPlayers"
						autocomplete="off"
						maxlength="200"
						bind:value={current.pending}
						onkeydown={(event) => {
							if (event.key !== 'Enter' || event.isComposing || !current.pending.trim()) return;
							event.preventDefault();
							addPlayer();
						}}
						{...control}
					/>
				{/snippet}
			</Field>
			<Button onclick={addPlayer}>Hinzufügen</Button>
		</div>
	</fieldset>

	<Field label="Notiz (optional)" error={sender.at('note')}>
		{#snippet children(control)}
			<textarea name="note" rows="2" bind:value={current.note} {...control}></textarea>
		{/snippet}
	</Field>

	<div class="buttons">
		<Button type="submit" variant="primary" disabled={sender.busy}>
			{play ? 'Speichern' : 'Partie eintragen'}
		</Button>
		<Button onclick={cancel}>Abbrechen</Button>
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
	/* Bleibt im Blatt sichtbar: Eintragen soll ohne Rollen gehen. */
	.buttons {
		position: sticky;
		bottom: 0;
		padding-block: var(--s3) 0;
		background: var(--bg);
		/* Verdeckt auch den unteren Rand des Blatts, unter dem sonst Felder durchliefen. */
		box-shadow: 0 calc(var(--s5) + env(safe-area-inset-bottom)) var(--bg);
	}
	/* Beide passen auch bei 320 px in eine Zeile. */
	.buttons > :global(.button) {
		padding-inline: var(--s4);
	}
	.buttons > :global([type='submit']) {
		flex: 1;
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
