<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import NameForm from '#lib/games/NameForm.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import DetailColumn from '../../DetailColumn.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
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
			<NameForm
				action="?/standort"
				label="Name des Standorts"
				submitLabel="Standort anlegen"
				done={refreshAll}
			/>
		{/snippet}
	</EmptyState>
{/if}

<style>
	.quiet {
		color: var(--muted);
	}
</style>
