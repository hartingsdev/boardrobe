<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import '#lib/ui/theme.css';
	import '#lib/ui/base.css';
	import favicon from '#lib/assets/favicon.svg';
	import { releaseEarlySubmits } from '#lib/ui/early-submit.js';
	import { setUiTexts } from '#lib/ui/texts.js';
	import { setTexts } from '#lib/texts/context.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Also for the error page, which is below this layout.
	setUiTexts(setTexts(untrack(() => data.texts)).ui);

	// The page is ready: early choices come back, forms submitted early are sent now.
	onMount(() => void releaseEarlySubmits(window));
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<link rel="manifest" href="/manifest.webmanifest" />
</svelte:head>

{@render children()}
