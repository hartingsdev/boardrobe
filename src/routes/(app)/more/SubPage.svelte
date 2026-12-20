<!-- Head of a page under “My stuff” with the way back. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { appName, areaName } from '../../nav.js';

	interface Props {
		title: string;
		/** For pages with two columns. */
		wide?: boolean;
		children: Snippet;
	}

	let { title, wide = false, children }: Props = $props();
</script>

<svelte:head><title>{title} – {appName}</title></svelte:head>

<PageBar {title} back={{ href: '/more', label: areaName }} />
<div class="content" class:wide>{@render children()}</div>

<style>
	.content {
		display: grid;
		gap: var(--s5);
		max-width: 35rem;
	}
	.wide {
		max-width: 64rem;
	}
</style>
