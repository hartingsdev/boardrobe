<script lang="ts">
	import { page } from '$app/state';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { useTexts } from '#lib/texts/context.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { appName, nav } from './nav.js';

	const t = useTexts();

	const missing = $derived(page.status === 404);
	/** SvelteKit's own words for an answer without a message, for example from a proxy or without a connection. */
	const wordless: Record<string, string> = { 'Not Found': t.common.notFoundText, 'Internal Error': t.common.unexpectedText };
	const message = $derived(page.error?.message ?? '');
	const title = $derived(missing ? t.common.notFoundTitle : t.common.errorTitle);
</script>

<svelte:head><title>{t.common.pageTitle({ page: title, app: appName })}</title></svelte:head>

<AppShell title={appName} nav={nav(t)} current={page.url.pathname}>
	<EmptyState page {title} text={wordless[message] ?? message}>
		{#snippet picture()}<Poster game={samplePoster(missing ? 'mars' : 'cauldron')} />{/snippet}
		{#snippet action()}<Button href="/games" variant="primary">{t.common.toGames}</Button>{/snippet}
	</EmptyState>
</AppShell>
