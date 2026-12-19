<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { dropForeignDrafts, tabStorage } from '#lib/games/drafts.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { appName, nav } from '../nav.js';
	import { DetailSlot, setDetailSlot } from './detail.svelte.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	onMount(() => dropForeignDrafts(tabStorage(), data.account));

	const slot = setDetailSlot(new DetailSlot());
</script>

<AppShell title={appName} {nav} current={page.url.pathname} detailLabel="Ausgewähltes Spiel" {children}>
	{#snippet detail()}{@render slot.content?.()}{/snippet}
</AppShell>
