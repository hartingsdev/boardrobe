<!--
	The picture of a game: its own, otherwise the drawn poster in the same shape; also when its own does not
	load. Without `fill` in 3:4 format as wide as the space, with `fill` it fills it completely.
-->
<script lang="ts">
	import { imageUrl, type ImageSize } from '#lib/shared/picture.js';
	import { posterSvg } from '#lib/games/poster.js';
	import type { PosterSource } from '#lib/shared/poster-source.js';

	interface Props {
		game: PosterSource & { imageId?: string | null };
		size?: ImageSize;
		/** Description of the game’s own picture; empty when the title is beside it. */
		alt?: string;
		fill?: boolean;
		/** Address of its own picture if it is not the one for the owner; `null` without a picture. */
		address?: string | null;
	}

	let { game, size = 'small', alt = '', fill = false, address }: Props = $props();

	const url = $derived(address === undefined ? imageUrl({ id: game.id, imageId: game.imageId ?? null }, size) : address);
	let failed = $state<string | null>(null);
	const picture = $derived(url !== failed ? url : null);
</script>

<span class={['poster', fill && 'fill', !picture && 'drawn']}>
	{#if picture}
		<img src={picture} {alt} loading={size === 'small' ? 'lazy' : 'eager'} decoding="async" onerror={() => (failed = url)} />
	{:else}
		<!-- Fixed drawing from poster.ts, never text from users. -->
		{@html posterSvg(game)}
	{/if}
</span>

<style>
	.poster {
		position: relative;
		display: block;
		aspect-ratio: 3 / 4;
		overflow: hidden;
		border-radius: var(--r-image);
		background: var(--surface);
		/* Outside the screen the browser does not draw it. Its size is fixed all the same, because it does not
		   come from the content: nothing shifts while scrolling, searching or jumping. */
		content-visibility: auto;
	}
	.fill {
		width: 100%;
		height: 100%;
		aspect-ratio: auto;
		border-radius: 0;
	}
	/* The grain of the paper; own photos stay as they are. */
	.drawn::after {
		content: '';
		position: absolute;
		inset: 0;
		background: var(--paper);
		pointer-events: none;
	}
	img,
	.poster > :global(svg) {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
