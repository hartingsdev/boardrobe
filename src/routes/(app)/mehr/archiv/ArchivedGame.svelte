<!-- Ein Spiel im Archiv: wiederherstellen oder, ohne Partien, löschen. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Sender } from '#lib/games/sender.svelte.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Field from '#lib/ui/Field.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';

	interface Props {
		/** `location` fehlt, wenn der Standort gelöscht wurde. */
		game: { id: number; title: string; plays: number; location: string | null };
		locations: { id: number; name: string }[];
	}

	let { game, locations }: Props = $props();

	const sender = new Sender();
	let place = $state('');
	const target = $derived(game.location ?? locations.find(({ id }) => String(id) === place)?.name);

	async function finish(message: string) {
		// Die Zeile verschwindet samt Fokus: weiter am Anfang des Inhalts.
		document.getElementById('inhalt')?.focus({ preventScroll: true });
		await refreshAll();
		showToast(message);
	}
</script>

<a href="/spiele/{game.id}">{game.title}</a>
<p>
	{game.plays ? `${game.plays}-mal gespielt` : 'Keine Partie eingetragen'}{game.location
		? `, stand hier: ${game.location}`
		: ''}
</p>
{#if sender.problem && !sender.at('locationId')}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
<div class="actions">
	{#if game.location || locations.length}
		<form
			method="POST"
			action="?/wiederherstellen"
			use:enhance={sender.send(() => finish(`„${game.title}“ steht wieder im Regal: ${target}`))}
		>
			<input type="hidden" name="id" value={game.id} />
			{#if !game.location}
				<Field label="Standort" error={sender.at('locationId')}>
					{#snippet children(control)}
						<select name="locationId" bind:value={place} {...control}>
							<option value="">Standort wählen</option>
							{#each locations as { id, name } (id)}<option value={String(id)}>{name}</option>{/each}
						</select>
					{/snippet}
				</Field>
			{/if}
			<Button type="submit" aria-label="Wiederherstellen: {game.title}" disabled={sender.busy}>
				Wiederherstellen
			</Button>
		</form>
	{:else}
		<p>Zum Wiederherstellen brauchst du zuerst einen <a class="inline" href="/mehr/standorte">Standort</a>.</p>
	{/if}
	{#if !game.plays}
		<Confirm label="Löschen" description="Löschen: {game.title}" question="„{game.title}“ endgültig löschen?">
			<form
				method="POST"
				action="?/loeschen"
				use:enhance={sender.send(() => finish(`„${game.title}“ ist gelöscht.`))}
			>
				<input type="hidden" name="id" value={game.id} />
				<Button type="submit" variant="danger" disabled={sender.busy}>Ja, löschen</Button>
			</form>
		</Confirm>
	{/if}
</div>

<style>
	a {
		display: flex;
		align-items: center;
		min-height: var(--tap);
		color: inherit;
		font-weight: 600;
		overflow-wrap: anywhere;
		text-decoration: none;
	}
	.inline {
		display: inline-flex;
		color: var(--action);
		text-decoration: underline;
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
		margin-top: var(--s3);
	}
	form {
		display: grid;
		gap: var(--s2);
		justify-items: start;
		min-width: 0;
	}
	@media (hover: hover) {
		a:hover {
			text-decoration: underline;
		}
	}
</style>
