<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { dropForeignDrafts, tabStorage } from '#lib/games/drafts.js';
	import { useTexts } from '#lib/texts/context.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { appName, nav } from '../nav.js';
	import type { LayoutProps } from './$types';

	const t = useTexts();

	let { data, children }: LayoutProps = $props();

	let account = untrack(() => data.account);
	/**
	 * A game already comes open from the server, but only the JavaScript turns it into a dialog. Until then
	 * `inert` locks everything behind it; never again afterwards, or the poster would not get the focus back on closing.
	 */
	let ready = $state(false);
	const covered = $derived(!ready && page.route.id === '/(app)/games/(list)/[id]');
	onMount(() => {
		ready = true;
		dropForeignDrafts(tabStorage(), account);
	});
	// Somebody else has signed in in another tab: everything already loaded is outdated too.
	afterNavigate(() => {
		if (data.account === account) return;
		account = data.account;
		dropForeignDrafts(tabStorage(), account);
		void refreshAll();
	});
</script>

<AppShell title={appName} nav={nav(t, data.news)} current={page.url.pathname} {covered} {children} />
