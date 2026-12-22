<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { dropForeignDrafts, tabStorage } from '#lib/games/drafts.js';
	import { useTexts } from '#lib/texts/context.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { firstIn, focusIfLost, topDialog } from '#lib/ui/focus.js';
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

	/** The link that led away from a page, by the address of that page: whoever comes back goes on from there. */
	const followed = new Map<string, string>();
	const address = ({ pathname, search }: { pathname: string; search: string }) => pathname + search;
	// Before, not after: somebody may turn back while the page is still opening.
	beforeNavigate(({ type, from, to }) => {
		if (type === 'link' && from?.url && to?.url) followed.set(address(from.url), address(to.url));
	});
	afterNavigate(({ type, from, to }) => {
		if (type === 'link' || !from?.url || !to?.url) return;
		// The collection does this itself, because its posters move there.
		if (from.route.id === '/(app)/games/(list)/[id]' && to.route.id === '/(app)/games/(list)') return;
		const target = followed.get(address(to.url));
		const dialog = topDialog();
		const active = document.activeElement;
		// Only from where every page and every sheet starts; a page may have put the focus somewhere else on purpose.
		if (!target || !(active === null || active === document.body || (dialog && active === firstIn(dialog)))) return;
		const scope = dialog ?? document.getElementById('content');
		const link = [...(scope?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])].find((a) => address(a) === target && a.checkVisibility());
		// Without the link it was in a sheet that is closed now: on with the button that opens it.
		const next = link ?? (dialog ? null : scope?.querySelector('[data-return]'));
		if (!next) return;
		if (active instanceof HTMLElement) active.blur();
		focusIfLost(next);
	});
</script>

<AppShell title={appName} nav={nav(t, data.news)} current={page.url.pathname} {covered} {children} />
