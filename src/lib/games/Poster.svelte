<!--
	Das Bild eines Spiels: das eigene, sonst das gezeichnete Plakat in derselben Form; auch dann, wenn das eigene
	nicht lädt. Ohne `fill` im Format 3:4 so breit wie der Platz, mit `fill` füllt es ihn ganz.
-->
<script lang="ts">
	import { imageUrl, type ImageSize } from '#lib/games/picture.js';
	import { posterSvg, type PosterSource } from '#lib/games/poster.js';

	interface Props {
		game: PosterSource & { imageId?: string | null };
		size?: ImageSize;
		/** Beschreibung des eigenen Bildes; leer, wenn der Titel daneben steht. */
		alt?: string;
		fill?: boolean;
	}

	let { game, size = 'klein', alt = '', fill = false }: Props = $props();

	const url = $derived(imageUrl({ id: game.id, imageId: game.imageId ?? null }, size));
	let failed = $state<string | null>(null);
	const picture = $derived(url !== failed ? url : null);
</script>

<span class={['poster', fill && 'fill']}>
	{#if picture}
		<img src={picture} {alt} loading={size === 'klein' ? 'lazy' : 'eager'} decoding="async" onerror={() => (failed = url)} />
	{:else}
		<!-- Feste Zeichnung aus poster.ts, nie Text von Nutzern. -->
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
		/* Außerhalb des Bildschirms zeichnet der Browser es nicht. Die Größe steht trotzdem fest, weil sie nicht
		   vom Inhalt kommt: Nichts verrutscht beim Rollen, Suchen oder Springen. */
		content-visibility: auto;
	}
	.fill {
		width: 100%;
		height: 100%;
		aspect-ratio: auto;
		border-radius: 0;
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
