<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import GameDetail from '#lib/games/GameDetail.svelte';
	import { WITH_DETAIL } from '#lib/ui/AppShell.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import DetailColumn from '../../../DetailColumn.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const wide = new MediaQuery(WITH_DETAIL, true);
	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));

	/** Das Blatt schließt sofort; die Adresse folgt. */
	let closedId = $state<number | null>(null);
	/** Liegt die Liste im Verlauf direkt davor, schließt auch der Knopf mit „Zurück“. */
	let cameFromList = false;
	/** Die Liste davor mit ihren Filtern, in der Schreibweise der Adresse, die Schließen dorthin bringt. */
	let listBefore = '';

	/** Pfad und Filter einer Adresse der Liste in einer Schreibweise, die sich vergleichen lässt. */
	const listUrl = (url: URL) => url.pathname + filterQuery(parseFilter(url.searchParams));

	afterNavigate((navigation) => {
		if (navigation.from?.route.id !== '/(app)/spiele/(liste)') return;
		cameFromList =
			navigation.type === 'link' || (navigation.type === 'popstate' && navigation.delta > 0);
		listBefore = listUrl(navigation.from.url);
	});

	function close() {
		if (closedId === data.game.id) return;
		closedId = data.game.id;
		if (cameFromList) history.back();
		else void goto(`/spiele${query}`, { replace: true, reset: false });
	}
</script>

<svelte:head><title>{data.game.title} – Brettspiele</title></svelte:head>

{#snippet detail(heading: boolean)}
	<GameDetail
		game={data.game}
		rank={data.rank}
		plays={data.plays}
		locations={data.locations}
		{query}
		{heading}
	/>
{/snippet}

<DetailColumn>
	{#if wide.current}
		<!-- Ersetzt den Eintrag im Verlauf und nimmt die jetzigen Filter mit. Steht die Liste mit genau diesen
		     Filtern direkt davor, geht es stattdessen einen Schritt zurück: Sonst läge sie zweimal im Verlauf, und
		     „Zurück“ sähe wirkungslos aus. -->
		<a
			class="close"
			href="/spiele{query}"
			data-sveltekit-replacestate
			data-sveltekit-reset="false"
			onclick={(event) => {
				const plain = event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
				if (!plain || !cameFromList || listBefore !== `/spiele${query}`) return;
				event.preventDefault();
				close();
			}}
		>
			Schließen
		</a>
		{@render detail(true)}
	{/if}
</DetailColumn>
<Sheet
	title={data.game.title}
	bind:open={() => !wide.current && closedId !== data.game.id, (open) => {
		if (!open) close();
	}}
>
	{@render detail(false)}
</Sheet>

<style>
	.close {
		display: flex;
		align-items: center;
		width: fit-content;
		min-height: var(--tap);
		margin: calc(-1 * var(--s3)) 0 var(--s1) auto;
		font-weight: 600;
	}
</style>
