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

<svelte:head><title>Games – {appName}</title></svelte:head>

{#if data.games.length}
	<!-- The collection itself is in the layout: it stays when a game opens on top of it. -->
{:else if data.locations.length}
	<EmptyState
		title="Nothing on the shelf yet"
		text="Title and location are enough, you can add everything else later."
	>
		{#snippet picture()}<Poster game={samplePoster('meeples')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/games/new">Add game</Button>{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title="Add a location first"
		text="That is the place where your shelf stands, for example “Home”. You can add more later."
	>
		{#snippet picture()}<Poster game={samplePoster('castle')} />{/snippet}
		{#snippet action()}
			<NameForm
				action="?/location"
				label="Name of the location"
				submitLabel="Add location"
				done={refreshAll}
			/>
		{/snippet}
	</EmptyState>
{/if}
