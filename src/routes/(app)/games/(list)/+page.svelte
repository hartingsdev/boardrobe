<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import NameForm from '#lib/games/NameForm.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.games.title, app: appName })}</title></svelte:head>

{#if data.games.length}
	<!-- The collection itself is in the layout: it stays when a game opens on top of it. -->
{:else if data.locations.length}
	<EmptyState
		title={t.games.emptyTitle}
		text={t.games.emptyText}
	>
		{#snippet picture()}<Poster game={samplePoster('meeples')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/games/new">{t.games.add}</Button>{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title={t.games.noLocationTitle}
		text={t.games.noLocationText}
	>
		{#snippet picture()}<Poster game={samplePoster('castle')} />{/snippet}
		{#snippet action()}
			<NameForm
				action="?/location"
				label={t.games.locationName}
				submitLabel={t.games.addLocation}
				done={refreshAll}
			/>
		{/snippet}
	</EmptyState>
{/if}
