<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import AskCard from '#lib/games/AskCard.svelte';
	import {
		filterQuery,
		minuteOptions,
		NO_FILTER,
		parseFilter,
		playerOptions,
		type GameFilter
	} from '#lib/games/filter.js';
	import { openPicture, samplePoster, tilePicture } from '#lib/games/poster.js';
	import Poster from '#lib/games/Poster.svelte';
	import PosterTile from '#lib/games/PosterTile.svelte';
	import PosterWall from '#lib/games/PosterWall.svelte';
	import { buildShelves } from '#lib/games/shelves.js';
	import { search as searchTitles } from '#lib/shared/search.js';
	import SuggestGame from '#lib/games/SuggestGame.svelte';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { morph } from '#lib/ui/motion.js';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import type { LayoutProps } from './$types';

	const t = useTexts();

	let { data, children }: LayoutProps = $props();

	// The address is the storage, this value leads: during fast typing the address lags behind.
	let filter = $state.raw(parseFilter(page.url.searchParams));
	let asking = $state(false);
	let heading = $state<HTMLElement>();
	let walls = $state<HTMLElement>();
	let filters = $state<HTMLElement>();
	let slim = $state<HTMLElement>();
	/** The filters have scrolled out above the bars; the slim row takes over until they are back. */
	let away = $state(false);
	/** Height of whatever stays at the top while scrolling: the title bar on a phone, the navigation on a wide screen. */
	let bars = $state(0);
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

	/** More than the height of the slim row, which lies over the end of the filters when it appears. */
	const SLIM = 72;
	const players = playerOptions(t);
	const minutes = minuteOptions(t);

	$effect(() => {
		const wide = matchMedia('(min-width: 720px)');
		const bar = () =>
			wide.matches ? document.getElementById('sections') : heading?.closest('header');
		const measure = () => (bars = Math.round(bar()?.getBoundingClientRect().height ?? 0));
		measure();
		const sizes = new ResizeObserver(measure);
		const current = bar();
		if (current) sizes.observe(current);
		wide.addEventListener('change', measure);
		return () => {
			sizes.disconnect();
			wide.removeEventListener('change', measure);
		};
	});

	$effect(() => {
		if (!filters) return;
		const watch = new IntersectionObserver(
			([entry]) => (away = !entry.isIntersecting && entry.boundingClientRect.top < entry.rootBounds!.top),
			// The row takes over a little before the filters are gone, so that it can also stay where the list starts below it.
			{ rootMargin: `-${bars + SLIM}px 0px 0px 0px` }
		);
		watch.observe(filters);
		return () => watch.disconnect();
	});

	/**
	 * A change in the slim row gives other games, usually fewer: then the list starts right below the row, as it does
	 * for the search, and does not carry on in the middle of something new.
	 */
	function changed(change: Partial<GameFilter>) {
		setFilter(change);
		if (!walls) return;
		const room = bars + (slim?.offsetHeight ?? 0) + 12;
		const top = walls.getBoundingClientRect().top;
		if (top < room) window.scrollBy({ top: top - room, behavior: 'instant' });
	}

	function reset() {
		// Where only the other filters are in the way, the text stays: it does find something.
		setFilter(hidden ? { ...NO_FILTER, text: filter.text } : NO_FILTER);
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
	const onlySimilar = $derived(shelves[0]?.key === 'similar');
	const query = $derived(filterQuery(filter));
	const searched = $derived(filter.text.trim());
	/** What to say if the text finds titles and only the other filters hide them; otherwise empty. */
	const hidden = $derived.by(() => {
		if (found || !searched) return '';
		const { items, onlySimilar } = searchTitles(data.games, filter.text, ({ title }) => title);
		if (!items.length) return '';
		return (onlySimilar ? t.games.hiddenSimilarText : t.games.hiddenText)(searched, items.length);
	});
</script>

<div inert={!ready && page.params.id !== undefined}>
	{#if data.games.length}
		<PageBar title={t.games.title} bind:heading>
			{#snippet action()}
				<!-- For whoever comes with a game in hand; quiet next to “What shall we play?”. -->
				<a class="add" href="/games/new" aria-label={t.games.add} title={t.games.add}>
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
				</a>
			{/snippet}
			{#snippet below()}
				<div class="text">
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
						<path d="M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0zM15.5 15.5L20 20" />
					</svg>
					<input
						type="search"
						aria-label={t.games.search}
						placeholder={t.games.searchPlaceholder}
						autocomplete="off"
						value={filter.text}
						oninput={(event) => search(event.currentTarget.value)}
					/>
				</div>
			{/snippet}
		</PageBar>
		{#if away}
			<!-- Sits at the start of the page, so that it can stay below the bars; lies over the games without pushing them down. -->
			<div class="slim" style:--bars="{bars}px">
				<div class="row" role="search" bind:this={slim}>
					<select
						aria-label={t.games.askPlayers}
						value={filter.players}
						onchange={(event) => changed({ players: Number(event.currentTarget.value) })}
					>
						{#each players as { value } (value)}
							<option {value}>{t.games.playerChoiceAlone(value)}</option>
						{/each}
					</select>
					<select
						aria-label={t.games.askMinutes}
						value={filter.minutes}
						onchange={(event) => changed({ minutes: Number(event.currentTarget.value) })}
					>
						{#each minutes as { value } (value)}
							<option {value}>{t.games.minuteChoiceAlone(value)}</option>
						{/each}
					</select>
				</div>
			</div>
		{/if}

		<div class="start">
			<AskCard games={data.games} onclick={() => (asking = true)} />
			<search bind:this={filters} inert={away}>
				<Segmented
					plain
					label={t.games.askPlayers}
					options={players}
					bind:value={() => filter.players, (players) => setFilter({ players })}
				/>
				<Segmented
					label={t.games.askMinutes}
					options={minutes}
					bind:value={() => filter.minutes, (minutes) => setFilter({ minutes })}
				/>
				{#if several && main}
					<div>
						<Toggle
							slider
							label={t.games.onlyAt(main.name)}
							bind:pressed={() => filter.main, (main) => setFilter({ main })}
						/>
					</div>
				{/if}
			</search>
		</div>

		<p class="visually-hidden" aria-live="polite">{hidden || (onlySimilar ? t.games.similarMatches(found) : t.games.matches(found))}</p>
		<div class="walls" bind:this={walls}>
			{#if onlySimilar}<p class="similar">{t.games.onlySimilar(searched)}</p>{/if}
			{#each shelves as shelf (shelf.key)}
				<PosterWall title={t.games.shelves[shelf.key]} count={shelf.games.length}>
					{#each shelf.games as game (game.id)}
						{@const { id, locationIds } = game}
						<PosterTile
							{game}
							href="/games/{id}{query}"
							players={filter.players}
							elsewhere={main && locationIds.includes(main.id)
								? []
								: locationIds.map((location) => names.get(location) ?? '').filter(Boolean)}
						/>
					{/each}
				</PosterWall>
			{:else}
				<EmptyState title={hidden ? t.games.hiddenTitle : t.games.noMatchTitle} text={hidden || t.games.noMatchText}>
					{#snippet picture()}<Poster game={samplePoster('moon')} />{/snippet}
					{#snippet action()}
						<div class="actions">
							{#if hidden}
								<!-- Adding comes second here: the game is probably there already. -->
								<Button variant="primary" onclick={reset}>{t.games.resetFilters}</Button>
							{/if}
							<!-- Whoever searches for a game that is not there often wants to add it next. -->
							{#if searched}
								<Button variant={hidden ? undefined : 'primary'} href="/games/new?title={encodeURIComponent(searched)}">
									{t.games.addSearched(searched)}
								</Button>
							{/if}
							{#if !hidden}<Button onclick={reset}>{t.games.resetFilters}</Button>{/if}
						</div>
					{/snippet}
				</EmptyState>
			{/each}
			{#if onlySimilar}
				<!-- After the similar ones, so that nobody adds a game a second time without having seen them. -->
				<div class="actions">
					<Button href="/games/new?title={encodeURIComponent(searched)}">{t.games.addSearched(searched)}</Button>
				</div>
			{/if}
		</div>
	{:else}
		<PageBar title={t.games.title} bind:heading />
	{/if}
</div>

{@render children()}

<Sheet bind:open={asking} title={t.suggest.title}>
	<SuggestGame games={data.games} lastPlayed={data.lastPlayed} locations={data.locations} {filter} />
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
		align-content: start;
		min-width: 0;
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
	.similar {
		/* Belongs to the heading below it. */
		margin-bottom: calc(var(--s3) - var(--s6));
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.add {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		border-radius: 50%;
		background: var(--surface);
		color: var(--ink);
	}
	.add path {
		stroke-width: 2.2;
	}
	.slim {
		position: sticky;
		top: var(--bars);
		z-index: 1;
		/* No height of its own: the row lies over the games. */
		height: 0;
	}
	.row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s2);
		padding: var(--s2) 0;
		background: var(--bg);
		border-bottom: 1px solid var(--line);
	}
	/*
	 * The page keeps more room free at the top for whatever gets the focus (scroll-padding) than there is between the
	 * bars and this row. Without this, focusing a field would push the page by the difference.
	 */
	.row select {
		scroll-margin-top: -40px;
	}
	.walls {
		display: grid;
		gap: var(--s6);
	}

	@media (max-width: 719px) {
		/* Like the title bar above it: edge to edge and in its colours. */
		.row {
			--ink: var(--on-bar);
			--line-control: var(--bar-line);
			margin: 0 calc(-1 * (var(--s4) + env(safe-area-inset-right))) 0 calc(-1 * (var(--s4) + env(safe-area-inset-left)));
			padding: var(--s2) calc(var(--s4) + env(safe-area-inset-right)) var(--s2) calc(var(--s4) + env(safe-area-inset-left));
			background: var(--bar);
			border-bottom: 0;
			color: var(--on-bar);
			color-scheme: dark;
		}
		.row select {
			background-color: var(--bar-field);
		}
	}

	@media (min-width: 720px) {
		/* Two fields as wide as the choices need, not as wide as the page. */
		.row {
			grid-template-columns: repeat(2, minmax(0, 15rem));
		}
	}

	@media (min-width: 1100px) {
		.start {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 36px;
			margin-bottom: 26px;
		}
		search {
			gap: var(--s5);
		}
	}
</style>
