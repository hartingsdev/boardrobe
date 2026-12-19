<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { dropForeignDrafts, tabStorage } from '#lib/games/drafts.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { appName, nav } from '../nav.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let account = untrack(() => data.account);
	/**
	 * Ein Spiel kommt vom Server schon offen, aber erst das JavaScript macht es zum Dialog. Bis dahin sperrt
	 * `inert` alles dahinter; danach nie wieder, sonst bekäme das Plakat beim Schließen den Fokus nicht zurück.
	 */
	let ready = $state(false);
	const covered = $derived(!ready && page.route.id === '/(app)/spiele/(liste)/[id]');
	onMount(() => {
		ready = true;
		dropForeignDrafts(tabStorage(), account);
	});
	// In einem anderen Tab hat sich jemand anderes angemeldet: Auch alles schon Geladene ist überholt.
	afterNavigate(() => {
		if (data.account === account) return;
		account = data.account;
		dropForeignDrafts(tabStorage(), account);
		void refreshAll();
	});
</script>

<AppShell title={appName} {nav} current={page.url.pathname} {covered} {children} />
