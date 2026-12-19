<script lang="ts">
	import { page } from '$app/state';
	import AppShell from '#lib/ui/AppShell.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { appName, nav } from './nav.js';

	const missing = $derived(page.status === 404);
	const title = $derived(missing ? 'Diese Seite gibt es nicht' : 'Das hat nicht geklappt');
</script>

<svelte:head><title>{title} – {appName}</title></svelte:head>

<AppShell title={appName} {nav}>
	<div class="page-head"><h1>{title}</h1></div>
	<p>
		{missing
			? 'Vielleicht wurde sie gelöscht, oder in der Adresse steckt ein Tippfehler.'
			: 'Versuch es in ein paar Minuten noch einmal.'}
	</p>
	<p class="back"><Button href="/spiele" variant="primary">Zur Startseite</Button></p>
</AppShell>

<style>
	.back {
		margin-top: var(--s5);
	}
</style>
