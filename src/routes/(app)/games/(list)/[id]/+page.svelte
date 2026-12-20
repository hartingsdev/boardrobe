<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import GameDetail from '#lib/games/GameDetail.svelte';
	import { openPicture, posterStyle, tilePicture } from '#lib/games/poster.js';
	import FullPage from '#lib/ui/FullPage.svelte';
	import { morph } from '#lib/ui/motion.js';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	let { data }: PageProps = $props();

	const id = $props.id();
	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));

	/** The game closes immediately, back into its poster in the collection; the address follows. */
	let closedId = $state<number | null>(null);
	/** If the list is directly before it in the history, the button closes with “Back” too. */
	let cameFromList = false;

	afterNavigate((navigation) => {
		if (navigation.from?.route.id !== '/(app)/games/(list)') return;
		cameFromList =
			navigation.type === 'link' || (navigation.type === 'popstate' && navigation.delta > 0);
	});

	let closingId: number | null = null;
	async function close() {
		const { id } = data.game;
		if (closingId === id) return;
		closingId = id;
		await morph(
			openPicture,
			async () => {
				closedId = id;
				await tick();
			},
			() => tilePicture(id)
		);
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
