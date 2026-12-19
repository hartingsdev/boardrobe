<script lang="ts">
	import { enhance } from '$app/forms';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Field from '#lib/ui/Field.svelte';
	import DetailColumn from '../../DetailColumn.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Spiele – Brettspiele</title></svelte:head>

{#if data.games.length}
	<DetailColumn><p class="quiet">Wähle ein Spiel aus dem Regal.</p></DetailColumn>
{:else if data.locations.length}
	<EmptyState
		title="Noch nichts im Regal"
		text="Titel und Standort genügen, alles andere kannst du später ergänzen."
	>
		{#snippet action()}<Button variant="primary" href="/spiele/neu">Spiel hinzufügen</Button>{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title="Lege zuerst einen Standort an"
		text="Das ist der Ort, an dem dein Regal steht, etwa „Zuhause“. Weitere kannst du später anlegen."
	>
		{#snippet action()}
			<form method="POST" action="?/standort" use:enhance>
				<Field label="Name des Standorts" error={form?.message}>
					{#snippet children(control)}
						<input name="name" autocomplete="off" value={form?.name ?? ''} {...control} />
					{/snippet}
				</Field>
				<Button type="submit" variant="primary">Standort anlegen</Button>
			</form>
		{/snippet}
	</EmptyState>
{/if}

<style>
	.quiet {
		color: var(--muted);
	}
	form {
		display: grid;
		gap: var(--s3);
		justify-items: start;
	}
</style>
