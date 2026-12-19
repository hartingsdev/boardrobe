<script lang="ts">
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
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
			text="Gibst du ein Spiel weg, das ihr schon gespielt habt, archivierst du es auf seiner Seite."
		>
			{#snippet picture()}<Poster game={samplePoster('mond')} />{/snippet}
		</EmptyState>
	{/if}
</SubPage>

<style>
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		padding: var(--s1) 0 var(--s4);
	}
	li + li {
		border-top: 1px solid var(--line);
	}
</style>
