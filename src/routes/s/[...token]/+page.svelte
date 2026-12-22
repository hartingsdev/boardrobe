<script lang="ts">
	import { page } from '$app/state';
	import { SOURCE_URL } from '#lib/about.js';
	import Collection from '#lib/games/Collection.svelte';
	import { ListFilter } from '#lib/games/list-filter.svelte.js';
	import { samplePoster } from '#lib/games/poster.js';
	import Poster from '#lib/games/Poster.svelte';
	import PosterTile from '#lib/games/PosterTile.svelte';
	import { SHARED_PATH, tokenIn, type SharedGame } from '#lib/shared/share-link.js';
	import { useTexts } from '#lib/texts/context.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { appName } from '../../nav.js';
	import Frame from './Frame.svelte';
	import type { PageProps } from './$types';

	const t = useTexts();

	let { data }: PageProps = $props();

	const filter = new ListFilter();
	const title = $derived(t.shared.heading(data.name));
	const address = (imageId: string | null) =>
		imageId && `${SHARED_PATH}${encodeURIComponent(tokenIn(page.params.token ?? ''))}/pictures/${imageId}`;
</script>

<Frame {title}>
	{#if data.games.length}
		<Collection {title} games={data.games} {filter} lead={t.shared.lead(data.games.length)}>
			{#snippet tile(game: SharedGame)}
				<!-- The server has already chosen the motif; categories and tags, which could decide it, stay private. -->
				<PosterTile
					game={{ ...game, categories: [], tags: [] }}
					players={filter.value.players}
					address={address(game.imageId)}
				/>
			{/snippet}
		</Collection>
	{:else}
		<PageBar {title} />
		<EmptyState title={t.shared.emptyTitle} text={t.shared.emptyText}>
			{#snippet picture()}<Poster game={samplePoster('meeples')} />{/snippet}
		</EmptyState>
	{/if}
	<footer>
		{t.shared.sharedWith(appName)}
		<!-- The licence wants everybody who uses the app over a network to be offered its source. -->
		<a href={SOURCE_URL} rel="noopener noreferrer">{t.shared.source}</a>
	</footer>
</Frame>

<style>
	footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--s4);
		margin-top: var(--s6);
		color: var(--muted);
		font-size: var(--text-small);
	}
	a {
		display: flex;
		align-items: center;
		min-height: var(--tap);
	}
</style>
