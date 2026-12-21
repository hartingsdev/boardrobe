<!-- A game in the collection: the poster and below it, never on it, title and facts. -->
<script lang="ts">
	import { ratingText, shortFacts } from '#lib/games/format.js';
	import Poster from '#lib/games/Poster.svelte';
	import Words from '#lib/games/Words.svelte';
	import type { Game } from '#lib/shared/types.js';

	interface Props {
		game: Game;
		href: string;
		/** Chosen number of players, 0 for none. */
		players: number;
		/** Location, if the game is not at the main location. */
		elsewhere: string | null;
	}

	let { game, href, players, elsewhere }: Props = $props();

	const advice = $derived(ratingText(game, players));
</script>

<a id="game-{game.id}" {href} data-sveltekit-reset="false">
	<span class="picture"><Poster {game} /></span>
	<b><Words text={game.title} names /></b>
	<span class="facts"><Words text={shortFacts(game)} /></span>
	{#if advice}<span class="advice"><Words text={advice} /></span>{/if}
	{#if elsewhere}<span class="facts"><Words text="Location: {elsewhere}" names /></span>{/if}
</a>

<style>
	a {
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
