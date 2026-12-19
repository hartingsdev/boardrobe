<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import NameForm from '#lib/games/NameForm.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Spiele – {appName}</title></svelte:head>

{#if data.games.length}
	<!-- Die Sammlung selbst steht im Layout: Sie bleibt, wenn sich ein Spiel darüber öffnet. -->
{:else if data.locations.length}
	<EmptyState
		title="Noch nichts im Regal"
		text="Titel und Standort genügen, alles andere kannst du später ergänzen."
	>
		{#snippet picture()}<Poster game={samplePoster('figuren')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/spiele/neu">Spiel hinzufügen</Button>{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title="Lege zuerst einen Standort an"
		text="Das ist der Ort, an dem dein Regal steht, etwa „Zuhause“. Weitere kannst du später anlegen."
	>
		{#snippet picture()}<Poster game={samplePoster('burg')} />{/snippet}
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
