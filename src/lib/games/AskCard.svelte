<!-- The red area “What shall we play?” with three posters from the collection. -->
<script lang="ts">
	import Poster from '#lib/games/Poster.svelte';
	import { featuredPosters } from '#lib/games/poster.js';
	import type { Game } from '#lib/shared/types.js';
	import { useTexts } from '#lib/texts/context.js';

	const t = useTexts();

	let { games, onclick }: { games: Game[]; onclick: () => void } = $props();

	/** Always drawn: own photos would only be cut-outs here. */
	const posters = $derived(featuredPosters(games).map((game) => ({ ...game, imageId: null })));
</script>

<!-- `data-return`: whoever left the suggestion for the form of a play comes back to here, see src/routes/(app)/+layout.svelte. -->
<button type="button" data-return {onclick}>
	<span class="text">
		<b>{t.suggest.title}</b>
		<span>{t.suggest.teaser}</span>
	</span>
	<span class="fan" aria-hidden="true">
		{#each posters as poster (poster.id)}<span class="card"><Poster game={poster} /></span>{/each}
	</span>
</button>

<style>
	button {
		position: relative;
		display: block;
		width: 100%;
		min-height: 150px;
		padding: 0;
		/* The outer posters deliberately stick out over the edge and are cut off there. */
		contain: paint;
		border: 0;
		border-radius: var(--r-card);
		background: var(--brand);
		color: var(--on-brand);
		text-align: left;
	}
	.text {
		display: grid;
		gap: var(--s2);
		align-content: center;
		padding: 18px 0 18px 18px;
	}
	b {
		/* So narrow that the question breaks into short lines. */
		width: 4.6em;
		font-family: var(--font-display);
		font-size: clamp(1.625rem, 8vw, 2.375rem);
		font-weight: var(--display-weight);
		letter-spacing: -0.005em;
		line-height: 1;
	}
	.text span {
		display: none;
		font-size: var(--text-small);
		font-weight: 500;
		line-height: 1.3;
	}
	.card {
		position: absolute;
		top: 20px;
		right: 11%;
		width: 29%;
		border-radius: var(--r-image);
		box-shadow: var(--shadow);
		transform-origin: 50% 130%;
		transition: transform 0.35s cubic-bezier(0.2, 1.3, 0.4, 1);
	}
	.card:nth-child(1) {
		transform: rotate(-15deg);
	}
	.card:nth-child(2) {
		transform: rotate(1deg);
	}
	.card:nth-child(3) {
		transform: rotate(17deg);
	}
	button:is(:hover, :focus-visible, :active) .card:nth-child(1) {
		transform: rotate(-21deg);
	}
	button:is(:hover, :focus-visible, :active) .card:nth-child(3) {
		transform: rotate(23deg);
	}

	@media (min-width: 720px) {
		button {
			min-height: 200px;
		}
		.text {
			width: 50%;
			padding: 26px 0 26px 28px;
		}
		.text span {
			display: block;
		}
		b {
			font-size: 3.25rem;
		}
		.card {
			top: 26px;
			right: 13%;
			width: 24%;
		}
	}
	@media (min-width: 1100px) {
		button {
			min-height: 250px;
		}
		.text {
			width: 58%;
		}
		b {
			font-size: 3.75rem;
		}
		.card {
			top: 40px;
			right: 12%;
			width: 26%;
		}
	}
</style>
