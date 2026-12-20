<!-- Head of a page under “My stuff” with the way back. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { appName, areaName } from '../../nav.js';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head><title>{title} – {appName}</title></svelte:head>

<PageBar {title} back={{ href: '/more', label: areaName }} />
<div class="content">{@render children()}</div>

<style>
	.content {
		display: grid;
		gap: var(--s5);
		max-width: 35rem;
	}
</style>
