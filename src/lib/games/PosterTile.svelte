<!-- A game in the collection: the poster and below it, never on it, title and facts. -->
<script lang="ts">
	import { rating } from '#lib/games/rating.js';
	import Poster from '#lib/games/Poster.svelte';
	import Words from '#lib/games/Words.svelte';
	import type { ShelfGame } from '#lib/games/shelves.js';
	import type { PosterSource } from '#lib/shared/poster-source.js';
	import { useTexts } from '#lib/texts/context.js';

	const t = useTexts();

	interface Props {
		game: ShelfGame & PosterSource & { imageId: string | null };
		/** The page of the game; without one the tile leads nowhere. */
		href?: string;
		/** Chosen number of players, 0 for none. */
		players: number;
		/** Its locations, if the game is not at the main location; otherwise empty. */
		elsewhere?: string[];
		/** See `Poster`. */
		address?: string | null;
	}

	let { game, href, players, elsewhere = [], address }: Props = $props();

	const known = $derived(rating(game, players));
	const advice = $derived(known && t.facts.advice({ rating: known, players }));
</script>

{#snippet content()}
	<span class="picture"><Poster {game} {address} /></span>
	<b><Words text={game.title} names /></b>
	<span class="facts"><Words text={t.facts.short(game)} /></span>
	{#if advice}<span class="advice"><Words text={advice} /></span>{/if}
	{#if elsewhere.length}<span class="facts"><Words text={t.games.elsewhere(elsewhere)} names /></span>{/if}
{/snippet}

{#if href}
	<a class="tile" id="game-{game.id}" {href} data-sveltekit-reset="false">{@render content()}</a>
{:else}
	<div class="tile">{@render content()}</div>
{/if}

<style>
	.tile {
		display: block;
		min-width: 0;
		border-radius: var(--r-image);
		color: inherit;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	b,
	.facts,
	.advice {
		/* For `Words`. */
		container-type: inline-size;
	}
	.picture {
		display: block;
		margin-bottom: var(--s2);
		border-radius: var(--r-image);
		box-shadow: var(--shadow-print);
		transition:
			transform 0.25s,
			scale 0.16s;
	}
	b {
		display: block;
		margin-bottom: 2px;
		font-size: var(--text-strong);
		line-height: 1.2;
	}
	.facts,
	.advice {
		display: block;
		font-size: var(--text-small);
		line-height: 1.35;
	}
	.facts {
		color: var(--muted);
	}
	.advice {
		font-weight: 650;
	}
	@media (prefers-reduced-motion: no-preference) {
		a:active .picture {
			scale: 0.965;
		}
	}
	@media (hover: hover) {
		a:hover .picture {
			transform: translateY(-4px) rotate(-0.8deg);
		}
	}
</style>
