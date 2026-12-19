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

	/** Das Spiel schließt sofort; die Adresse folgt. */
	let closedId = $state<number | null>(null);
	/** Liegt die Liste im Verlauf direkt davor, schließt auch der Knopf mit „Zurück“. */
	let cameFromList = false;

	afterNavigate((navigation) => {
		if (navigation.from?.route.id !== '/(app)/spiele/(liste)') return;
		cameFromList =
			navigation.type === 'link' || (navigation.type === 'popstate' && navigation.delta > 0);
	});

	function close() {
		if (closedId === data.game.id) return;
		closedId = data.game.id;
		if (cameFromList) history.back();
		else void goto(`/spiele${query}`, { replace: true, reset: false });
	}
</script>

<svelte:head><title>{data.game.title} – {appName}</title></svelte:head>

{#key data.game.id}
	<FullPage
		open={closedId !== data.game.id}
		labelledby="{id}-title"
		back="/spiele{query}"
		onclose={close}
		theme={posterStyle(data.game)}
	>
		<GameDetail
			game={data.game}
			rank={data.rank}
			plays={data.plays}
			locations={data.locations}
			{query}
			titleId="{id}-title"
		/>
	</FullPage>
{/key}
