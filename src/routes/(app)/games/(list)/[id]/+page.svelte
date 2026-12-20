<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import GameDetail from '#lib/games/GameDetail.svelte';
	import { posterStyle } from '#lib/games/poster.js';
	import FullPage from '#lib/ui/FullPage.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	let { data }: PageProps = $props();

	const id = $props.id();
	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));

	/** The game closes immediately; the address follows. */
	let closedId = $state<number | null>(null);
	/** If the list is directly before it in the history, the button closes with “Back” too. */
	let cameFromList = false;

	afterNavigate((navigation) => {
		if (navigation.from?.route.id !== '/(app)/games/(list)') return;
		cameFromList =
			navigation.type === 'link' || (navigation.type === 'popstate' && navigation.delta > 0);
	});

	function close() {
		if (closedId === data.game.id) return;
		closedId = data.game.id;
		if (cameFromList) history.back();
		else void goto(`/games${query}`, { replace: true, reset: false });
	}
</script>

<svelte:head><title>{data.game.title} – {appName}</title></svelte:head>

{#key data.game.id}
	<FullPage
		open={closedId !== data.game.id}
		labelledby="{id}-title"
		title={data.game.title}
		back="/games{query}"
		onclose={close}
		theme={posterStyle(data.game)}
	>
		<GameDetail
			game={data.game}
			rank={data.rank}
			plays={data.plays}
			explainers={data.explainers}
			locations={data.locations}
			{query}
			titleId="{id}-title"
		/>
	</FullPage>
{/key}
