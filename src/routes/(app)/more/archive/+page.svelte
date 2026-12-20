<script lang="ts">
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import SubPage from '../SubPage.svelte';
	import ArchivedGame from './ArchivedGame.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="Archive">
	{#if data.games.length}
		<p>These games are no longer on the shelf. Their plays stay in the diary.</p>
		<ul>
			{#each data.games as game (game.id)}
				<li><ArchivedGame {game} locations={data.locations} /></li>
			{/each}
		</ul>
	{:else}
		<EmptyState
			title="The archive is empty"
			text="When you give away a game you have already played, you can archive it under “Edit” on its page."
		>
			{#snippet picture()}<Poster game={samplePoster('moon')} />{/snippet}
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
