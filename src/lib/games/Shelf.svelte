<!-- Ein Regalbrett mit seinen Schachteln. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, count, children }: { title: string; count: number; children: Snippet } = $props();

	const id = $props.id();
</script>

<section aria-labelledby={id}>
	<header>
		<h2 {id}>{title}</h2>
		<span>{count} {count === 1 ? 'Spiel' : 'Spiele'}</span>
	</header>
	<div class="stack">{@render children()}</div>
</section>

<style>
	section {
		/* Die Schachteln richten sich nach der Breite des Bretts, nicht des Fensters. */
		container-type: inline-size;
		min-width: 0;
	}
	header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--s3);
		margin-bottom: var(--s2);
	}
	header span {
		color: var(--muted);
		font-size: var(--text-small);
		font-weight: 600;
	}
	.stack {
		padding: 0 6px;
		border-bottom: 7px solid var(--board);
	}
</style>
