<script lang="ts">
	import { page } from '$app/state';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { appName, nav } from '../nav.js';
	import { DetailSlot, setDetailSlot } from './detail.svelte.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const slot = setDetailSlot(new DetailSlot());
</script>

<AppShell title={appName} {nav} current={page.url.pathname} detailLabel="Ausgewähltes Spiel" {children}>
	{#snippet detail()}{@render slot.content?.()}{/snippet}
</AppShell>
