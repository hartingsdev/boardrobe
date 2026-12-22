<!--
	A list of games with everything to look through it: title bar with the search, filters, their slim row while
	scrolling, and the shelves by playing time. Used by the games of the owner and by the page behind a link to a shelf;
	what only one of them has comes as a snippet.
-->
<script lang="ts" generics="G extends ShelfGame">
	import type { Snippet } from 'svelte';
	import { minuteOptions, NO_FILTER, playerOptions, type GameFilter } from '#lib/games/filter.js';
	import type { ListFilter } from '#lib/games/list-filter.svelte.js';
	import { samplePoster } from '#lib/games/poster.js';
	import Poster from '#lib/games/Poster.svelte';
	import PosterWall from '#lib/games/PosterWall.svelte';
	import { buildShelves, type ShelfGame } from '#lib/games/shelves.js';
	import { search as searchTitles } from '#lib/shared/search.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';

	const t = useTexts();

	interface Props {
		title: string;
		games: G[];
		filter: ListFilter;
		/** Only games at this location; `null`: all. */
		locationId?: number | null;
		/** A visible line above the shelves as long as nothing is filtered; after that it says how many games fit. */
		lead?: string;
		/** The heading, for whoever wants to move the focus there. */
		heading?: HTMLElement;
		tile: Snippet<[G]>;
		/** In the title bar, next to the heading. */
		action?: Snippet;
		/** Next to the filters. */
		beside?: Snippet;
		/** A further filter below the others. */
		further?: Snippet;
		/** What to do about a title that was searched for and is not there; `first` if that is the most likely next step. */
		add?: Snippet<[title: string, first: boolean]>;
	}

	let {
		title,
		games,
		filter,
		locationId = null,
		lead,
		heading = $bindable(),
		tile,
		action,
		beside,
		further,
		add
	}: Props = $props();

	let walls = $state<HTMLElement>();
	let filters = $state<HTMLElement>();
	let slim = $state<HTMLElement>();
	/** The filters have scrolled out above the bars; the slim row takes over until they are back. */
	let away = $state(false);
	/** Height of whatever stays at the top while scrolling: the title bar on a phone, the navigation on a wide screen. */
	let bars = $state(0);

	/** The field stays in view while scrolling; the matches should then start right below it. */
	function search(text: string) {
		filter.set({ text });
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
		filter.set(change);
		if (!walls) return;
		const room = bars + (slim?.offsetHeight ?? 0) + 12;
		const top = walls.getBoundingClientRect().top;
		if (top < room) window.scrollBy({ top: top - room, behavior: 'instant' });
	}

	function reset() {
		// Where only the other filters are in the way, the text stays: it does find something.
		filter.set(hidden ? { ...NO_FILTER, text: filter.value.text } : NO_FILTER);
		// The button disappears along with the focus.
		heading?.focus({ preventScroll: true });
	}

	const shelves = $derived(
		buildShelves(games, {
			text: filter.value.text,
			players: filter.value.players || null,
			minutes: filter.value.minutes || null,
			locationId
		})
	);
	const found = $derived(shelves.reduce((sum, shelf) => sum + shelf.games.length, 0));
	const onlySimilar = $derived(shelves[0]?.key === 'similar');
	const searched = $derived(filter.value.text.trim());
	/** What to say if the text finds titles and only the other filters hide them; otherwise empty. */
	const hidden = $derived.by(() => {
		if (found || !searched) return '';
		const { items, onlySimilar } = searchTitles(games, filter.value.text, ({ title }) => title);
		if (!items.length) return '';
		return (onlySimilar ? t.games.hiddenSimilarText : t.games.hiddenText)(searched, items.length);
	});
	const filtered = $derived(searched !== '' || filter.value.players > 0 || filter.value.minutes > 0);
	const count = $derived(hidden || (onlySimilar ? t.games.similarMatches(found) : t.games.matches(found)));
	/** Nothing found and only similar ones have a visible message of their own. */
	const visible = $derived(lead !== undefined && !onlySimilar && found > 0);
</script>

<PageBar {title} {action} bind:heading>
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
				value={filter.value.text}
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
				value={filter.value.players}
				onchange={(event) => changed({ players: Number(event.currentTarget.value) })}
			>
				{#each players as { value } (value)}
					<option {value}>{t.games.playerChoiceAlone(value)}</option>
				{/each}
			</select>
			<select
				aria-label={t.games.askMinutes}
				value={filter.value.minutes}
				onchange={(event) => changed({ minutes: Number(event.currentTarget.value) })}
			>
				{#each minutes as { value } (value)}
					<option {value}>{t.games.minuteChoiceAlone(value)}</option>
				{/each}
			</select>
		</div>
	</div>
{/if}

<div class={['start', beside && 'halves']}>
	{@render beside?.()}
	<search bind:this={filters} inert={away}>
		<Segmented
			plain
			label={t.games.askPlayers}
			options={players}
			bind:value={() => filter.value.players, (players) => filter.set({ players })}
		/>
		<Segmented
			label={t.games.askMinutes}
			options={minutes}
			bind:value={() => filter.value.minutes, (minutes) => filter.set({ minutes })}
		/>
		{@render further?.()}
	</search>
</div>

<p class={visible ? 'lead' : 'visually-hidden'} aria-live="polite">{lead !== undefined && !filtered ? lead : count}</p>
<div class="walls" bind:this={walls}>
	{#if onlySimilar}<p class="similar">{t.games.onlySimilar(searched)}</p>{/if}
	{#each shelves as shelf (shelf.key)}
		<PosterWall title={t.games.shelves[shelf.key]} count={shelf.games.length}>
			{#each shelf.games as game (game.id)}
				{@render tile(game)}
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
					{#if searched}{@render add?.(searched, !hidden)}{/if}
					{#if !hidden}<Button onclick={reset}>{t.games.resetFilters}</Button>{/if}
				</div>
			{/snippet}
		</EmptyState>
	{/each}
	{#if onlySimilar && add}
		<!-- After the similar ones, so that nobody adds a game a second time without having seen them. -->
		<div class="actions">{@render add(searched, false)}</div>
	{/if}
</div>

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
	.lead {
		margin-bottom: var(--s5);
		color: var(--muted);
	}
	.similar {
		/* Belongs to the heading below it. */
		margin-bottom: calc(var(--s3) - var(--s6));
		color: var(--muted);
		overflow-wrap: anywhere;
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
		.halves {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 36px;
			margin-bottom: 26px;
		}
		search {
			gap: var(--s5);
		}
	}
</style>
