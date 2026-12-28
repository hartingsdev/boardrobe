<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { takeAnew } from '#lib/games/anew.js';
	import { dropForeignDrafts, tabStorage } from '#lib/games/drafts.js';
	import { noteArrival, stayWhenOffline } from '#lib/games/offline.js';
	import { useTexts } from '#lib/texts/context.js';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { firstIn, focusIfLost, topDialog } from '#lib/ui/focus.js';
	import { arrivedAt, problemsHere, showProblem } from '#lib/ui/Toast.svelte';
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
	onMount(() =>
		stayWhenOffline(() => !!navigating.to, () => {
			showProblem(t.common.offline);
			// SvelteKit still takes itself to be on the way, and then nobody is asked before the next change of page,
			// for example about unsaved entries. A change to this very page, which needs nothing from the server, ends that.
			return new Promise<void>((done) =>
				setTimeout(() => void goto(address(location) + location.hash, { replace: true, reset: false }).finally(done))
			);
		})
	);
	afterNavigate(noteArrival);
	// Somebody else has signed in in another tab: everything already loaded is outdated too.
	afterNavigate(() => {
		if (data.account === account) return;
		account = data.account;
		dropForeignDrafts(tabStorage(), account);
		void refreshAll();
	});

	const address = ({ pathname, search }: { pathname: string; search: string }) => pathname + search;

	// Sets the page up anew for a message link, see anew.ts: together with the change of page, or, if the address stays
	// the same, right after.
	let again = $state(0);
	let together = 0;
	const generation = $derived.by(() => {
		if (takeAnew(address(page.url))) together++;
		return again + together;
	});
	afterNavigate(({ to }) => {
		if (to?.url && takeAnew(address(to.url))) again++;
	});
	/** The visible links to `target` in the topmost sheet or, without one, in the content. */
	const linksTo = (target: string, scope: Element | null | undefined) =>
		[...(scope?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])].filter((a) => address(a) === target && a.checkVisibility());

	/**
	 * The link that led away from a page, by the address of that page: whoever comes back goes on from there. A page may
	 * have several to the same address, hence `nth`. `null`: it was outside the content, for example in the navigation.
	 */
	const followed = new Map<string, { target: string; nth: number; inSheet: boolean } | null>();
	// Before, not after: somebody may turn back while the page is still opening.
	/** The navigation was started with one of the links to the sections. */
	let bySections = false;
	beforeNavigate((navigation) => {
		const { type, from, to } = navigation;
		bySections = type === 'link' && navigation.event.target instanceof Element && !!navigation.event.target.closest('#sections');
		if (type !== 'link' || !from?.url || !to?.url) return;
		const pressed = navigation.event.target;
		const link = pressed instanceof Element ? pressed.closest('a') : null;
		const sheet = link?.closest('dialog');
		const target = address(to.url);
		const nth = link ? linksTo(target, sheet ?? document.getElementById('content')).indexOf(link) : -1;
		followed.set(address(from.url), nth < 0 ? null : { target, nth, inSheet: !!sheet });
	});
	afterNavigate(({ type, from, to }) => {
		if (type === 'link' || !from?.url || !to?.url) return;
		// The collection does this itself, because its posters move there.
		if (from.route.id === '/(app)/games/(list)/[id]' && to.route.id === '/(app)/games/(list)') return;
		const pressed = followed.get(address(to.url));
		const dialog = topDialog();
		const active = document.activeElement;
		// Only from where every page and every sheet starts; a page may have put the focus somewhere else on purpose.
		if (!pressed || !(active === null || active === document.body || (dialog && active === firstIn(dialog)))) return;
		// It was in a sheet without an address of its own, which is closed now: on with the button that opens it.
		const closed = pressed.inSheet && !dialog;
		const links = linksTo(pressed.target, dialog ?? document.getElementById('content'));
		const next = closed ? document.querySelector('#content [data-return]') : (links[pressed.nth] ?? links.at(-1));
		if (!next) return;
		if (active instanceof HTMLElement) active.blur();
		focusIfLost(next);
	});

	/** The plays of the diary open in a sheet above it. */
	const pageOf = ({ pathname }: URL) => (pathname.startsWith('/diary/') ? '/diary' : pathname);

	// A new page takes the focus to its heading. Otherwise it is nowhere: Tab would start at the top of the window again,
	// and a screen reader would not say where somebody is. Registered after the way back, which comes first.
	afterNavigate(({ type, from, to }) => {
		// The section one is already in, pressed again, starts anew as well. Filters that change the address do not.
		if (!from?.url || !to?.url || (pageOf(from.url) === pageOf(to.url) && !bySections)) return;
		// Back to where somebody had scrolled to: the heading is out of sight there, and the next Tab would jump to it.
		if (type === 'popstate' && window.scrollY > 0) return;
		// A game is a sheet above the collection, which looks after the focus itself on closing. From a game on to a
		// form is a new page like any other.
		const game = '/(app)/games/(list)/[id]';
		const closed = from.route.id === game && to.route.id === '/(app)/games/(list)';
		if (closed || to.route.id === game || topDialog()) return;
		if (document.activeElement && document.activeElement !== document.body) return;
		document.querySelector<HTMLElement>('#content h1')?.focus({ preventScroll: true });
	});

	let dropProblems = () => {};
	beforeNavigate(() => void (dropProblems = problemsHere()));
	afterNavigate(({ from, to }) => {
		if (!to?.url) return;
		if (from?.url && pageOf(from.url) !== pageOf(to.url)) dropProblems();
		arrivedAt(address(to.url));
	});
</script>

<AppShell title={appName} nav={nav(t, data.news)} current={page.url.pathname} {covered}>
	{#key generation}{@render children()}{/key}
</AppShell>
