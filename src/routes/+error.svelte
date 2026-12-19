<script lang="ts">
	import { page } from '$app/state';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { appName, nav } from './nav.js';

	const missing = $derived(page.status === 404);
	const title = $derived(missing ? 'Diese Seite gibt es nicht' : 'Das hat nicht geklappt');
</script>

<svelte:head><title>{title} – {appName}</title></svelte:head>

<AppShell title={appName} {nav} current={page.url.pathname}>
	<EmptyState page {title} text={page.error?.message ?? ''}>
		{#snippet picture()}<Poster game={samplePoster(missing ? 'mars' : 'kessel')} />{/snippet}
		{#snippet action()}<Button href="/spiele" variant="primary">Zur Startseite</Button>{/snippet}
	</EmptyState>
</AppShell>
