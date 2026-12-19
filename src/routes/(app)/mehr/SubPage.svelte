<!-- Kopf einer Seite unter „Mehr“ mit dem Weg zurück. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { appName } from '../../nav.js';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head><title>{title} – {appName}</title></svelte:head>

<a class="up" href="/mehr">
	<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
	Mehr
</a>
<div class="page-head"><h1>{title}</h1></div>
<div class="content">{@render children()}</div>

<style>
	.up {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
		margin-left: -5px;
		min-height: var(--tap);
		font-weight: 600;
		text-decoration: none;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.content {
		display: grid;
		gap: var(--s5);
		max-width: 35rem;
	}
</style>
