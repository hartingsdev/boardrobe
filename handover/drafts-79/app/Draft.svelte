<!-- One draft: the real components of the app in the frame of the app, with a tiny router. -->
<script>
	import { onMount, tick } from 'svelte';
	import AppShell from '#lib/ui/AppShell.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import AskCard from '#lib/games/AskCard.svelte';
	import Collection from '#lib/games/Collection.svelte';
	import GameForm from '#lib/games/GameForm.svelte';
	import PlayForm from '#lib/games/PlayForm.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import PosterTile from '#lib/games/PosterTile.svelte';
	import SuggestGame from '#lib/games/SuggestGame.svelte';
	import { submittedValues } from '#lib/games/form.js';
	import { ListFilter } from '#lib/games/list-filter.svelte.js';
	import { headerStyle, samplePoster } from '#lib/games/poster.js';
	import { todayInBerlin } from '#lib/shared/dates.js';
	import { setTexts } from '#lib/texts/context.js';
	import { setUiTexts } from '#lib/ui/texts.js';
	import { showToast } from '#lib/ui/Toast.svelte';
	import AccessPage from '../src/routes/(app)/more/access/+page.svelte';
	import { nav, SHARE_ICON } from '../src/routes/nav.js';
	import { games, locations, people } from './data.js';

	let { texts, problems, start, point, variant, lang } = $props();
	const t = setTexts(texts);
	setUiTexts(t.ui);
	const places = locations(lang === 'de');
	const filter = new ListFilter();
	const today = todayInBerlin(new Date());
	const PATHS = { games: '/games', access: '/more/access', game: '/games/new', play: '/diary/new' };
	let path = $state(PATHS[start]);
	let asking = $state(false);
	let error = $state.raw(null);
	let round = $state(0);
	let chosen = $state();
	const open = $derived(games.find(({ id }) => path === `/games/${id}`));
	const names = new Map(places.map(({ id, name }) => [id, name]));
	const theme = $derived(headerStyle(games.find(({ id }) => id === chosen)));

	window.draftGo = async (url) => {
		const next = url.split('?')[0];
		if (next === path) return;
		path = next; error = null; round++;
		await tick(); scrollTo(0, 0);
	};
	window.draftUpdate = (result) => (error = result.data);
	window.draftAnswer = (form, data) => {
		const fail = (field, message) => ({ type: 'failure', status: 400, data: { field, message } });
		if (path === '/games/new') {
			if (!data.get('title').trim()) return fail('title', problems.titleMissing);
			if (!data.getAll('locationIds').length) return fail('locationIds', problems.chooseLocation);
			return { type: 'redirect', status: 303, location: '/games' };
		}
		if (path === '/diary/new') return data.get('gameId') ? { type: 'redirect', status: 303, location: '/diary' } : fail('gameId', problems.chooseGame);
		return { type: 'success', status: 200, data: { name: data.get('name') || 'Codex', secret: 'example-key' } };
	};
	function follow(event) {
		const link = event.target.closest?.('a[href]');
		if (!link || link.getAttribute('href').startsWith('#')) return;
		event.preventDefault();
		const to = link.getAttribute('href').split('?')[0];
		if (to !== '/more/share') void window.draftGo(to);
	}

	// Variant C: the bars leave on the way down and come back on the way up. Nobody loses the focus: while it is in a bar, the
	// bars stay; when it goes to a game, they make room.
	onMount(() => {
		if (point !== 'bars' || variant !== 'C') return;
		const root = document.documentElement;
		const low = matchMedia('(max-width: 719px) and (max-height: 500px)');
		let last = scrollY, tabbing = false;
		const inBar = (element) => !!element?.closest?.('.page-bar, #sections');
		const set = (away) => root.toggleAttribute('data-bars-away', away && low.matches);
		const onscroll = () => {
			const by = scrollY - last;
			if (Math.abs(by) < 6) return;
			last = scrollY;
			if (scrollY < 40 && !tabbing) set(false);
			else if (by > 0) set(!inBar(document.activeElement) || !document.activeElement.matches(':focus-visible'));
			else if (!tabbing) set(false);
		};
		const onfocus = ({ target }) => { if (inBar(target)) set(false); else if (tabbing) set(true); };
		const key = ({ key }) => (tabbing = key === 'Tab'), free = () => (tabbing = false);
		addEventListener('scroll', onscroll, { passive: true });
		document.addEventListener('focusin', onfocus);
		addEventListener('keydown', key, true);
		for (const type of ['wheel', 'touchstart', 'pointerdown']) addEventListener(type, free, { passive: true });
	});
	// The room for the bar at the bottom follows its real height.
	onMount(() => {
		if (point !== 'text' || variant === 'today') return;
		const bar = document.getElementById('sections');
		new ResizeObserver(() => document.documentElement.style.setProperty('--nav-room', `${bar.offsetHeight - 1}px`)).observe(bar);
	});
</script>

<svelte:document onclick={follow} />
<AppShell title="Boardrobe" nav={nav(t)} current={path === '/diary/new' ? '/diary' : path}>
	{#if path === '/games'}
		<Collection title={t.games.title} {games} {filter} locationId={filter.value.main ? 1 : null}>
			{#snippet action()}
				<div class="round">
					<a href="/more/share" aria-label={t.share.title} title={t.share.title}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d={SHARE_ICON} /></svg></a>
					<a href="/games/new" aria-label={t.games.add} title={t.games.add}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></a>
				</div>
			{/snippet}
			{#snippet beside()}<AskCard {games} onclick={() => (asking = true)} />{/snippet}
			{#snippet further()}
				<div><Toggle slider label={t.games.onlyAt(places[0].name)} bind:pressed={() => filter.value.main, (main) => filter.set({ main })} /></div>
			{/snippet}
			{#snippet tile(game)}
				<PosterTile {game} href="/games/{game.id}" players={filter.value.players} elsewhere={game.locationId === 1 ? [] : [names.get(game.locationId)]} />
			{/snippet}
			{#snippet add(title, first)}<Button variant={first ? 'primary' : undefined} href="/games/new">{t.games.addSearched(title)}</Button>{/snippet}
		</Collection>
	{:else if open}
		<PageBar title={open.title} back={{ href: '/games', label: t.games.title }} />
		<div class="big"><Poster game={open} /></div>
	{:else if path === '/games/new'}
		<PageBar title={t.gameForm.addTitle} back={{ href: '/games', label: t.games.title }} />
		{#key round}
			<GameForm values={{ ...submittedValues(), locationIds: [1] }} locations={places} categories={['Familienspiel', 'Kartenspiel']} tags={['Drafting', 'Zu zweit']}
				players={people} {error} submitLabel={t.gameForm.addTitle} cancelHref="/games" done={t.gameForm.added} />
		{/key}
	{:else if path === '/more/access'}
		<AccessPage data={{ clientId: 'boardrobe', mcpUrl: 'https://example.org/mcp', keys: [], today }} />
	{:else if path === '/more'}
		<PageBar title={t.common.area} /><Button href="/more/access">{t.more.access}</Button>
	{:else if path === '/stats'}
		<PageBar title={t.common.nav.stats} />
	{:else}
		<PageBar title={t.diary.title} />
		<EmptyState title={t.diary.emptyTitle} text={t.diary.emptyText}>
			{#snippet picture()}<Poster game={samplePoster('moon')} />{/snippet}
			{#snippet action()}<Button variant="primary" href="/diary/new">{t.diary.log}</Button>{/snippet}
		</EmptyState>
	{/if}
</AppShell>
<Sheet bind:open={asking} title={t.suggest.title}><SuggestGame {games} lastPlayed={new Map()} locations={places} filter={filter.value} /></Sheet>
<Sheet title={t.playForm.logTitle} {theme} bind:open={() => path === '/diary/new', (open) => { if (!open) void window.draftGo('/diary'); }}>
	<PlayForm games={games.map((game) => ({ ...game }))} locations={places} places={[]} players={people} {today} bind:chosen cancel={() => window.draftGo('/diary')}
		done={async (result) => { await window.draftGo(result.location); showToast(t.playForm.logged); }} />
</Sheet>

<style>
	.round { display: flex; flex: none; gap: var(--s2); }
	.round a { display: grid; place-items: center; width: var(--tap); height: var(--tap); border-radius: 50%; background: var(--surface); color: var(--ink); }
	.round path { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
	.big { max-width: 320px; }
</style>
