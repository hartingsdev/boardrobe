<!-- Frame of the pages behind a link to a shelf: no navigation, because nothing else of the app is open to visitors. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useTexts } from '#lib/texts/context.js';
	import { appName } from '../../nav.js';

	const t = useTexts();

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head>
	<title>{t.common.pageTitle({ page: title, app: appName })}</title>
	<!-- As the headers say; see hooks.server.ts. -->
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<main>{@render children()}</main>

<style>
	main {
		max-width: var(--page-width);
		min-width: 0;
		margin: 0 auto;
		padding: calc(var(--s3) + env(safe-area-inset-top)) calc(var(--s4) + env(safe-area-inset-right))
			calc(var(--s6) + env(safe-area-inset-bottom)) calc(var(--s4) + env(safe-area-inset-left));
	}

	@media (min-width: 720px) {
		main {
			padding: calc(var(--s5) + env(safe-area-inset-top)) calc(var(--gutter) + env(safe-area-inset-right)) var(--s6)
				calc(var(--gutter) + env(safe-area-inset-left));
		}
	}
</style>
