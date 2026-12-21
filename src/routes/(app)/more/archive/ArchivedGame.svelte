<!-- A game in the archive: restore it or, without plays, delete it. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { playsText } from '#lib/games/format.js';
	import GameRow from '#lib/games/GameRow.svelte';
	import type { PosterGame } from '#lib/shared/poster-source.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Field from '#lib/ui/Field.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';

	interface Props {
		/** `location` is missing if the location has been deleted. */
		game: PosterGame & { plays: number; location: string | null };
		locations: { id: number; name: string }[];
	}

	let { game, locations }: Props = $props();

	const sender = new Sender();
	let place = $state('');
	const target = $derived(game.location ?? locations.find(({ id }) => String(id) === place)?.name);

	async function finish(message: string) {
		// The row disappears along with the focus: continue at the start of the content.
		document.getElementById('content')?.focus({ preventScroll: true });
		await refreshAll();
		showToast(message);
	}
</script>

<GameRow {game} href="/games/{game.id}">
	<span>{game.plays ? playsText(game.plays) : 'No play logged'}</span>
	{#if game.location}<span>Last location: {game.location}</span>{/if}
</GameRow>
{#if sender.problem && !sender.at('locationId')}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
<div class="actions">
	{#if game.location || locations.length}
		<form
			method="POST"
			action="?/restore"
			use:enhance={sender.send(() => finish(`“${game.title}” is back on the shelf: ${target}`))}
		>
			<input type="hidden" name="id" value={game.id} />
			{#if !game.location}
				<Field label="Location" error={sender.at('locationId')}>
					{#snippet children(control)}
						<select name="locationId" bind:value={place} {...control}>
							<option value="">Choose a location</option>
							{#each locations as { id, name } (id)}<option value={String(id)}>{name}</option>{/each}
						</select>
					{/snippet}
				</Field>
			{/if}
			<Button type="submit" aria-label="Restore: {game.title}" disabled={sender.busy}>
				Restore
			</Button>
		</form>
	{:else}
		<p>To restore it, you first need a <a href="/more/locations">location</a>.</p>
	{/if}
	{#if !game.plays}
		<Confirm label="Delete" description="Delete: {game.title}" question="Delete “{game.title}” for good?">
			<form
				method="POST"
				action="?/delete"
				use:enhance={sender.send(() => finish(`“${game.title}” has been deleted.`))}
			>
				<input type="hidden" name="id" value={game.id} />
				<Button type="submit" variant="danger" disabled={sender.busy}>Yes, delete</Button>
			</form>
		</Confirm>
	{/if}
</div>

<style>
	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap);
		color: var(--ink);
	}
	p {
		color: var(--muted);
		font-size: var(--text-small);
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--s2);
		margin-top: var(--s2);
	}
	form {
		display: grid;
		gap: var(--s2);
		justify-items: start;
		min-width: 0;
	}
</style>
