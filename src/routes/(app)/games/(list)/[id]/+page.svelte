<script module lang="ts">
	/**
	 * Where the open game was opened from, so that the arrow leads back there: the collection, but also Stats or the
	 * archive. Outlives this page, because editing a game leaves it for a while. A reload forgets it, then the
	 * collection is the way back.
	 */
	let origin: { game: string; href: string; list: boolean; /** Directly before the game in the history. */ direct: boolean } | null =
		null;
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import GameDetail from '#lib/games/GameDetail.svelte';
	import { openPicture, posterStyle, tilePicture } from '#lib/games/poster.js';
	import { useTexts } from '#lib/texts/context.js';
	import FullPage from '#lib/ui/FullPage.svelte';
	import { morph } from '#lib/ui/motion.js';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	const id = $props.id();
	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));

	/** The game closes immediately, back into its poster in the collection; the address follows. */
	let closedId = $state<number | null>(null);
	/** The page the arrow leads to, if it is not the collection. */
	let elsewhere = $state<string | null>(null);

	afterNavigate((navigation) => {
		const { from, to, type } = navigation;
		// A change to this very page, as after staying without a connection, leaves the history as it was.
		if (type === 'goto' && from?.url.href === to?.url?.href) return;
		const game = to?.params?.id ?? '';
		const list = from?.route.id === '/(app)/games/(list)';
		const opened = type === 'link' || (type === 'popstate' && navigation.delta > 0);
		// Pages of the game itself, for editing it, are no place to go back to.
		if (opened && from?.url && (list || !from.route.id?.startsWith('/(app)/games/'))) {
			origin = { game, href: from.url.pathname + from.url.search, list, direct: true };
		} else if (origin?.game !== game) {
			origin = null;
		} else if (type !== 'popstate') {
			// Back from editing: other entries are in between now.
			origin.direct = false;
		}
		elsewhere = origin && !origin.list ? origin.href : null;
	});

	let closingId: number | null = null;
	async function close() {
		const { id } = data.game;
		if (closingId === id) return;
		closingId = id;
		// The page it came from appears by itself; the collection below would only flash up in between.
		if (elsewhere !== null) {
			if (origin?.direct) history.back();
			else void goto(elsewhere, { replace: true });
			return;
		}
		await morph(
			openPicture,
			async () => {
				closedId = id;
				await tick();
			},
			() => tilePicture(id)
		);
		if (origin?.direct) history.back();
		else void goto(`/games${query}`, { replace: true, reset: false });
	}
</script>

<svelte:head><title>{t.common.pageTitle({ page: data.game.title, app: appName })}</title></svelte:head>

{#key data.game.id}
	<FullPage
		open={closedId !== data.game.id}
		labelledby="{id}-title"
		title={data.game.title}
		back={elsewhere ?? `/games${query}`}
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
