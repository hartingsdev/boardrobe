<!-- Head of a page under “My stuff” with the way back. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useTexts } from '#lib/texts/context.js';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { appName } from '../../nav.js';

	const t = useTexts();

	interface Props {
		title: string;
		/** For pages with two columns. */
		wide?: boolean;
		children: Snippet;
	}

	let { title, wide = false, children }: Props = $props();
</script>

<svelte:head><title>{t.common.pageTitle({ page: title, app: appName })}</title></svelte:head>

<PageBar {title} back={{ href: '/more', label: t.common.area }} />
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
