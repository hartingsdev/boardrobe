<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { browser } from '$app/env';
	import { onNavigate } from '$app/navigation';
	import '#lib/ui/theme.css';
	import '#lib/ui/base.css';
	import favicon from '#lib/assets/favicon.svg';
	import { isOutdated, pageLoadedIn } from '#lib/games/page-language.js';
	import { holdSelection, releaseEarlySubmits } from '#lib/ui/early-submit.js';
	import { setUiTexts } from '#lib/ui/texts.js';
	import { setTexts } from '#lib/texts/context.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Also for the error page, which is below this layout.
	setUiTexts(setTexts(untrack(() => data.texts)).ui);

	const language = untrack(() => data.language);
	onMount(() => pageLoadedIn(language));
	// The language has changed elsewhere: the next page is loaded as a whole. The address is already the new one, and
	// nothing of that page is there yet, so it neither uses up a draft nor a notice before it is loaded.
	onNavigate(() => {
		if (!isOutdated()) return;
		location.reload();
		return new Promise(() => {});
	});

	// Typing over a selected text has to replace it, also if the page becomes ready in between. This component is set up
	// before all fields.
	const returnSelection = browser ? holdSelection() : undefined;
	// The page is ready: early choices come back, forms submitted early are sent now.
	onMount(() => {
		void tick().then(returnSelection);
		void releaseEarlySubmits(window);
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<link rel="manifest" href="/manifest.webmanifest" />
</svelte:head>

{@render children()}
