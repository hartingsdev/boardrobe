<script lang="ts">
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { useTexts } from '#lib/texts/context.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import SubPage from '../SubPage.svelte';
	import ArchivedGame from './ArchivedGame.svelte';
	import type { PageProps } from './$types';

	const t = useTexts();

	let { data }: PageProps = $props();
</script>

<SubPage title={t.archive.title}>
	{#if data.games.length}
		<p>{t.archive.intro}</p>
		<ul>
			{#each data.games as game (game.id)}
				<li><ArchivedGame {game} locations={data.locations} /></li>
			{/each}
		</ul>
	{:else}
		<EmptyState
			title={t.archive.emptyTitle}
			text={t.archive.emptyText}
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
