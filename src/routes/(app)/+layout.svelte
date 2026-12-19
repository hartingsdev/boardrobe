<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { dropForeignDrafts, tabStorage } from '#lib/games/drafts.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { appName, nav } from '../nav.js';
	import { DetailSlot, setDetailSlot } from './detail.svelte.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let account = untrack(() => data.account);
	onMount(() => dropForeignDrafts(tabStorage(), account));
	// In einem anderen Tab hat sich jemand anderes angemeldet: Auch alles schon Geladene ist überholt.
	afterNavigate(() => {
		if (data.account === account) return;
		account = data.account;
		dropForeignDrafts(tabStorage(), account);
		void refreshAll();
	});

	const slot = setDetailSlot(new DetailSlot());
</script>

<AppShell title={appName} {nav} current={page.url.pathname} detailLabel="Ausgewähltes Spiel" {children}>
	{#snippet detail()}{@render slot.content?.()}{/snippet}
</AppShell>
