<!-- Formular zum Eintragen und Ändern einer Partie; prüft nichts selbst, das tut die Fachlogik. -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { ActionResult } from '$app/forms';
	import { adoptNames, KEEP, playValues, type PlayFormValues } from '#lib/games/play-form.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import type { Play } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	interface Props {
		/** Das schon gewählte Spiel beim Eintragen. */
		gameId?: number;
		/** Die Partie, die geändert wird. */
		play?: Play;
		games: { id: number; title: string; locationId: number | null }[];
		locations: { id: number; name: string }[];
		/** In der Reihenfolge, in der sie zur Wahl stehen. */
		players: { id: number; name: string }[];
		/** Heute als `JJJJ-MM-TT`: Vorgabe und spätester Tag. */
		today: string;
		action?: string;
		/** Hinweis über dem Formular. */
		notice?: string;
		done: (result: ActionResult) => Promise<void>;
		cancel: () => void;
	}

	let { gameId, play, games, locations, players, today, action, notice, done, cancel }: Props = $props();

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
	const draft = keepDraft(
		'partie',
		() => $state.snapshot({ ...current, placeChosen }),
		({ placeChosen: chosen, ...values }) => {
			current = { ...values, ...adoptNames(values, [], players) };
			placeChosen = chosen;
			restored = true;
		}
	);
	onMount(() => {
		// Nach `keepDraft`: Ein Entwurf bringt seine Kennung mit. `randomUUID` gibt es nur über https.
		if (play || current.requestId) return;
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		current.requestId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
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
		return sender.send(done, draft)(input);
	}}
>
	{#if general}<p class="general" role="alert">{general}</p>{/if}
	{#if restored}<p role="status">{KEPT}</p>{:else if notice}<p role="status">{notice}</p>{/if}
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
		gap: var(--s4);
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
		font-weight: 600;
	}
	legend span {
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
	.add {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--s2);
		align-items: end;
	}
</style>
