<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import AddTile from '#lib/games/AddTile.svelte';
	import AskCard from '#lib/games/AskCard.svelte';
	import {
		filterQuery,
		MINUTE_CHOICES,
		NO_FILTER,
		parseFilter,
		PLAYER_CHOICES,
		type GameFilter
	} from '#lib/games/filter.js';
	import { openPicture, samplePoster, tilePicture } from '#lib/games/poster.js';
	import Poster from '#lib/games/Poster.svelte';
	import PosterTile from '#lib/games/PosterTile.svelte';
	import PosterWall from '#lib/games/PosterWall.svelte';
	import { buildShelves } from '#lib/games/shelves.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { morph } from '#lib/ui/motion.js';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const playerOptions = PLAYER_CHOICES.map((n) => ({ value: n, label: n ? String(n) : 'Any' }));
	const minuteLabels: Record<number, string> = { 0: 'Any', 30: '30 min', 60: '1 hr', 120: '2 hrs' };
	const minuteOptions = MINUTE_CHOICES.map((n) => ({ value: n, label: minuteLabels[n] }));

	// The address is the storage, this value leads: during fast typing the address lags behind.
	let filter = $state.raw(parseFilter(page.url.searchParams));
	let asking = $state(false);
	let heading = $state<HTMLElement>();
	let walls = $state<HTMLElement>();
	/** Like `covered` in ../../+layout.svelte: only until the open game is a dialog. */
	let ready = $state(false);
	onMount(() => void (ready = true));

	function setFilter(change: Partial<GameFilter>) {
		filter = { ...filter, ...change };
		void goto(page.url.pathname + filterQuery(filter), { replace: true, reset: false });
	}

	/** The field stays in view while scrolling; the matches should then start right below it. */
	function search(text: string) {
		setFilter({ text });
		if (walls && walls.getBoundingClientRect().top < 0) walls.scrollIntoView();
	}

	function reset() {
		setFilter(NO_FILTER);
		// The button disappears along with the focus.
		heading?.focus({ preventScroll: true });
	}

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
		// Links, Back and Forward bring their own filters; `goto` comes from here.
		if (type === 'link' || type === 'popstate') filter = parseFilter(page.url.searchParams);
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
	const shelves = $derived(
		buildShelves(data.games, {
			text: filter.text,
			players: filter.players || null,
			minutes: filter.minutes || null,
			locationId: filter.main && several && main ? main.id : null
		})
	);
	const found = $derived(shelves.reduce((sum, shelf) => sum + shelf.games.length, 0));
	const query = $derived(filterQuery(filter));
	const searched = $derived(filter.text.trim());
</script>

<div inert={!ready && page.params.id !== undefined}>
	{#if data.games.length}
		<PageBar title="Games" bind:heading>
			{#snippet below()}
				<div class="text">
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
						<path d="M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0zM15.5 15.5L20 20" />
					</svg>
					<input
						type="search"
						aria-label="Search games"
						placeholder="Search"
						autocomplete="off"
						value={filter.text}
						oninput={(event) => search(event.currentTarget.value)}
					/>
				</div>
			{/snippet}
		</PageBar>
		<div class="start">
			<AskCard games={data.games} onclick={() => (asking = true)} />
			<search>
				<Segmented
					plain
					label="How many players?"
					options={playerOptions}
					bind:value={() => filter.players, (players) => setFilter({ players })}
				/>
				<Segmented
					label="How much time do you have?"
					options={minuteOptions}
					bind:value={() => filter.minutes, (minutes) => setFilter({ minutes })}
				/>
				<div class="row">
					{#if several && main}
						<Toggle
							slider
							label="Only {main.name}"
							bind:pressed={() => filter.main, (main) => setFilter({ main })}
						/>
					{/if}
					<!-- For whoever comes with a game in hand; quiet next to “What shall we play?”. -->
					<a class="add" href="/games/new">
						<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
						Add game
					</a>
				</div>
			</search>
		</div>

		<p class="visually-hidden" aria-live="polite">{found === 1 ? '1 match' : `${found} matches`}</p>
		<div class="walls" bind:this={walls}>
			{#each shelves as shelf, index (shelf.key)}
				<PosterWall title={shelf.title} count={shelf.games.length}>
					{#each shelf.games as game (game.id)}
						{@const { id, locationIds } = game}
						<PosterTile
							{game}
							href="/games/{id}{query}"
							players={filter.players}
							elsewhere={main && locationIds.includes(main.id)
								? null
								: locationIds.map((location) => names.get(location)).join(', ') || null}
						/>
					{/each}
					<!-- After the last game: quiet, so that “What shall we play?” stays the main action. -->
					{#if index === shelves.length - 1}<AddTile href="/games/new" />{/if}
				</PosterWall>
			{:else}
				<EmptyState title="No game fits" text="Change the players, time or search.">
					{#snippet picture()}<Poster game={samplePoster('moon')} />{/snippet}
					{#snippet action()}
						<div class="actions">
							<!-- Whoever searches for a game that is not there often wants to add it next. -->
							{#if searched}
								<Button variant="primary" href="/games/new?title={encodeURIComponent(searched)}">
									Add “{searched}”
								</Button>
							{/if}
							<Button onclick={reset}>Reset filters</Button>
						</div>
					{/snippet}
				</EmptyState>
			{/each}
		</div>
	{:else}
		<PageBar title="Games" bind:heading />
	{/if}
</div>

{@render children()}

<Sheet bind:open={asking} title="What shall we play?">
	<p>Suggestions are coming in the next step. Until then, the filters will help you.</p>
</Sheet>

<style>
	.start {
		display: grid;
		gap: 22px;
		margin-bottom: 30px;
	}
	search {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s3);
		align-content: space-between;
		min-width: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
	}
	.text {
		position: relative;
	}
	.text input {
		padding: 0 var(--s1) 0 42px;
	}
	/* While nothing is entered, the space for the clear button should not cut off “Search” on a narrow screen. */
	.text input:placeholder-shown::-webkit-search-cancel-button {
		display: none;
	}
	.text svg {
		position: absolute;
		top: calc((var(--control) - 24px) / 2);
		left: 12px;
		color: var(--muted);
		pointer-events: none;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		/* A long title wraps instead of widening the page. */
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.add {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 6px;
		min-height: var(--tap);
		padding: 0 var(--s1);
		border-radius: var(--r-control);
		color: var(--muted);
		font-size: var(--text-small);
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
	}
	.add path {
		stroke-width: 2.2;
	}
	@media (hover: hover) {
		.add:hover {
			color: var(--ink);
			text-decoration: underline;
		}
	}
	.walls {
		display: grid;
		gap: var(--s6);
	}

	@media (min-width: 1100px) {
		.start {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 36px;
			margin-bottom: 26px;
		}
	}
</style>
