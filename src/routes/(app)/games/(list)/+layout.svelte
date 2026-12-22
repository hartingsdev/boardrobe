<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import AskCard from '#lib/games/AskCard.svelte';
	import Collection from '#lib/games/Collection.svelte';
	import { filterQuery } from '#lib/games/filter.js';
	import { ListFilter } from '#lib/games/list-filter.svelte.js';
	import { openPicture, tilePicture } from '#lib/games/poster.js';
	import PosterTile from '#lib/games/PosterTile.svelte';
	import SuggestGame from '#lib/games/SuggestGame.svelte';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { morph } from '#lib/ui/motion.js';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import type { Game } from '#lib/shared/types.js';
	import { SHARE_ICON } from '../../../nav.js';
	import type { LayoutProps } from './$types';

	const t = useTexts();

	let { data, children }: LayoutProps = $props();

	const filter = new ListFilter();
	let asking = $state(false);
	let heading = $state<HTMLElement>();
	/** Like `covered` in ../../+layout.svelte: only until the open game is a dialog. */
	let ready = $state(false);
	onMount(() => void (ready = true));

	// A poster grows into the page of its game. On the way back through the history it returns to its place; the
	// arrow and Escape close the game themselves (see [id]/+page.svelte), then nothing is open here any more.
	onNavigate(({ from, to, complete }) => {
		const GAME = '/(app)/games/(list)/[id]';
		const LIST = '/(app)/games/(list)';
		const opens = from?.route.id === LIST && to?.route.id === GAME;
		const closes = from?.route.id === GAME && to?.route.id === LIST && openPicture() !== null;
		if (!opens && !closes) return;
		const tile = () => tilePicture((opens ? to : from)?.params?.id ?? '');
		return new Promise<void>((go) => {
			void morph(
				opens ? tile : openPicture,
				async () => {
					go();
					await complete;
					await tick();
				},
				opens ? openPicture : tile
			);
		});
	});

	afterNavigate(({ type, from, to }) => {
		// After closing a game, things continue at its poster.
		const closed = to?.params?.id ? undefined : from?.params?.id;
		if (!closed || document.activeElement !== document.body) return;
		const tile = document.getElementById(`game-${closed}`);
		// Deleted, archived or no longer matching the filter: then to the heading, without scrolling to it.
		(tile ?? heading)?.focus({ preventScroll: true });
		// Back restores the old position itself. Whoever opened the game directly did not have one yet.
		if (type === 'goto') tile?.scrollIntoView({ block: 'center' });
	});

	const main = $derived(data.locations.find((location) => location.isMain));
	const several = $derived(data.locations.length > 1);
	const names = $derived(new Map(data.locations.map(({ id, name }) => [id, name])));
	const query = $derived(filterQuery(filter.value));
</script>

<div inert={!ready && page.params.id !== undefined}>
	{#if data.games.length}
		<Collection
			title={t.games.title}
			games={data.games}
			{filter}
			locationId={filter.value.main && several && main ? main.id : null}
			bind:heading
		>
			{#snippet action()}
				<!-- For whoever comes with a game in hand, or wants to show the shelf; quiet next to “What shall we play?”. -->
				<div class="round">
					<a href="/more/share" aria-label={t.share.title} title={t.share.title}>
						<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d={SHARE_ICON} /></svg>
					</a>
					<a href="/games/new" aria-label={t.games.add} title={t.games.add}>
						<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
					</a>
				</div>
			{/snippet}
			{#snippet beside()}<AskCard games={data.games} onclick={() => (asking = true)} />{/snippet}
			{#snippet further()}
				{#if several && main}
					<div>
						<Toggle
							slider
							label={t.games.onlyAt(main.name)}
							bind:pressed={() => filter.value.main, (main) => filter.set({ main })}
						/>
					</div>
				{/if}
			{/snippet}
			{#snippet tile(game: Game)}
				{@const { id, locationIds } = game}
				<PosterTile
					{game}
					href="/games/{id}{query}"
					players={filter.value.players}
					elsewhere={main && locationIds.includes(main.id)
						? []
						: locationIds.map((location) => names.get(location) ?? '').filter(Boolean)}
				/>
			{/snippet}
			{#snippet add(title: string, alone: boolean)}
				<!-- Whoever searches for a game that is not there often wants to add it next. -->
				<Button variant={alone ? 'primary' : undefined} href="/games/new?title={encodeURIComponent(title)}">
					{t.games.addSearched(title)}
				</Button>
			{/snippet}
		</Collection>
	{:else}
		<PageBar title={t.games.title} bind:heading />
	{/if}
</div>

{@render children()}

<Sheet bind:open={asking} title={t.suggest.title}>
	<SuggestGame games={data.games} lastPlayed={data.lastPlayed} locations={data.locations} filter={filter.value} />
</Sheet>

<style>
	.round {
		display: flex;
		flex: none;
		gap: var(--s2);
	}
	.round a {
		display: grid;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		border-radius: 50%;
		background: var(--surface);
		color: var(--ink);
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
