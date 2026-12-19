<script lang="ts">
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import SubPage from '../SubPage.svelte';
	import ArchivedGame from './ArchivedGame.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="Archivierte Spiele">
	{#if data.games.length}
		<p>Diese Spiele stehen nicht mehr im Regal. Ihre Partien bleiben im Tagebuch.</p>
		<ul>
			{#each data.games as game (game.id)}
				<li><ArchivedGame {game} locations={data.locations} /></li>
			{/each}
		</ul>
	{:else}
		<EmptyState
			title="Das Archiv ist leer"
			text="Gibst du ein Spiel weg, das ihr schon gespielt habt, archivierst du es in seinen Details."
		/>
	{/if}
</SubPage>

<style>
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		padding: var(--s2) 0 var(--s4);
		border-bottom: 1px solid var(--line);
	}
</style>
