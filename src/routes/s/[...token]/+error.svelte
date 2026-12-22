<!-- A link that does not work, whatever the reason: the page must not tell a wrong one from an expired or deleted one. -->
<script lang="ts">
	import { page } from '$app/state';
	import { samplePoster } from '#lib/games/poster.js';
	import Poster from '#lib/games/Poster.svelte';
	import ShelfGap from '#lib/games/ShelfGap.svelte';
	import { useTexts } from '#lib/texts/context.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Frame from './Frame.svelte';

	const t = useTexts();

	const missing = $derived(page.status === 404);
	const title = $derived(missing ? t.shared.unavailable : t.common.errorTitle);
</script>

{#if missing}
	<Frame {title} full>
		<div class="wall">
			<div class="words">
				<h1>{title}</h1>
				<p>{page.error?.message}</p>
			</div>
			<ShelfGap />
		</div>
	</Frame>
{:else}
	<Frame {title}>
		<EmptyState page {title} text={t.common.unexpectedText}>
			{#snippet picture()}<Poster game={samplePoster('cauldron')} />{/snippet}
		</EmptyState>
	</Frame>
{/if}

<style>
	/* The text gets the height it needs; if the window is too low for both, the page scrolls. */
	.wall {
		position: relative;
		display: grid;
		grid-template: minmax(min-content, 1fr) clamp(190px, 54dvh, 1040px) / minmax(0, 1fr);
		min-height: 100dvh;
		background: var(--surface);
	}
	/* The grain of the paper, as on the posters; below the text. */
	.wall::after {
		content: '';
		position: absolute;
		inset: 0;
		background: var(--paper);
		pointer-events: none;
	}
	.words {
		position: relative;
		z-index: 1;
		display: grid;
		gap: var(--s3);
		place-content: center;
		justify-items: center;
		padding: calc(var(--s5) + env(safe-area-inset-top)) calc(var(--s4) + env(safe-area-inset-right)) var(--s5)
			calc(var(--s4) + env(safe-area-inset-left));
		text-align: center;
	}
	h1 {
		font-size: min(17vw, clamp(var(--text-h1), 1.6rem + 2.8vw, 4.25rem));
	}
	p {
		max-width: 34rem;
		color: var(--muted);
		font-size: clamp(var(--text-strong), 1rem + 0.28vw, 1.25rem);
		text-wrap: pretty;
	}
	/* Nothing moves aside for a scrollbar here, and an empty strip would cut the shelf off before the edge. */
	:global(html:has(.wall)) {
		scrollbar-gutter: auto;
	}
	@media (forced-colors: active) {
		.wall::after {
			display: none;
		}
	}
	@media (max-height: 480px) {
		.wall {
			grid-template-rows: minmax(min-content, 1fr) max(130px, 44dvh);
		}
	}
</style>
