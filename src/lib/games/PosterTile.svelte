<!-- Ein Spiel in der Sammlung: das Plakat und darunter, nie darauf, Titel und Angaben. -->
<script lang="ts">
	import { ratingText, shortFacts } from '#lib/games/format.js';
	import Poster from '#lib/games/Poster.svelte';
	import Words from '#lib/games/Words.svelte';
	import type { Game } from '#lib/games/types.js';

	interface Props {
		game: Game;
		href: string;
		/** Gewählte Personenzahl, 0 für keine. */
		players: number;
		/** Standort, wenn das Spiel nicht am Hauptstandort steht. */
		elsewhere: string | null;
	}

	let { game, href, players, elsewhere }: Props = $props();

	const advice = $derived(ratingText(game, players));
</script>

<a id="spiel-{game.id}" {href} data-sveltekit-reset="false">
	<span class="picture"><Poster {game} /></span>
	<b><Words text={game.title} /></b>
	<span class="facts"><Words text={shortFacts(game)} /></span>
	{#if advice}<span class="advice"><Words text={advice} /></span>{/if}
	{#if elsewhere}<span class="facts"><Words text="Steht hier: {elsewhere}" /></span>{/if}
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
		/* Für `Words`. */
		container-type: inline-size;
	}
	.picture {
		display: block;
		margin-bottom: var(--s2);
		transition: transform 0.25s;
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
	@media (hover: hover) {
		a:hover .picture {
			transform: translateY(-4px) rotate(-0.8deg);
		}
	}
</style>
