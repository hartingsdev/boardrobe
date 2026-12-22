<!-- A section of the collection with its posters. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useTexts } from '#lib/texts/context.js';

	const t = useTexts();

	let { title, count, children }: { title: string; count: number; children: Snippet } = $props();

	const id = $props.id();
</script>

<section aria-labelledby={id}>
	<header>
		<h2 {id}>{title}</h2>
		<span>{t.count.games(count)}</span>
	</header>
	<div class="wall">{@render children()}</div>
</section>

<style>
	header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--s3);
		margin-bottom: var(--s3);
	}
	header span {
		flex: none;
		color: var(--muted);
		font-size: var(--text-small);
		font-weight: 500;
	}
	.wall {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s5) var(--s3);
		align-items: start;
	}

	@media (min-width: 720px) {
		header {
			justify-content: start;
		}
		.wall {
			/* Four side by side on a tablet in portrait, even next to a scrollbar. */
			grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
			gap: 30px 22px;
		}
	}
	@media (min-width: 1100px) {
		.wall {
			grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
		}
	}
</style>
