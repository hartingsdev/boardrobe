<!-- Zeichnung nach Art des Spiels. -->
<script lang="ts">
	import { motifFor } from '#lib/games/motifs.js';

	let { tags }: { tags: string[] } = $props();
</script>

<svg
	viewBox="0 0 80 40"
	fill="none"
	stroke="currentColor"
	stroke-width="2.5"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<!-- Feste Zeichnung aus motifs.ts, nie Text von Nutzern. -->
	{@html motifFor(tags)}
</svg>

<style>
	svg {
		display: block;
		width: 100%;
	}
</style>
