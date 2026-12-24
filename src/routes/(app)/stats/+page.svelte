<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import PickList from '#lib/games/PickList.svelte';
	import RankList from '#lib/games/RankList.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepListed } from '#lib/games/statistics-rows.js';
	import LeaveGuard from '#lib/games/LeaveGuard.svelte';
	import { keepDraft } from '#lib/games/submit.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import { focusIfLost } from '#lib/ui/focus.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	const SHORT = 5;
	const titles = t.stats.lists;
	const LISTS = ['most', 'longest', 'never', 'open'] as const;
	type List = (typeof LISTS)[number];

	const id = $props.id();
	/** The full list that is open as a sheet, from the address. */
	const open = $derived.by(() => {
		const name = page.url.searchParams.get('list') ?? '';
		return LISTS.find((list) => list === name) ?? null;
	});
	const hasPlays = $derived(data.most.length > 0);
	const hasGames = $derived(hasPlays || data.never.length > 0 || data.open.length > 0);

	let selected = $state<number[]>([]);
	// If the list is reloaded (other tab, other account), games that are no longer in it drop out:
	// otherwise they would be counted and sent without anybody seeing them.
	$effect(() => {
		const kept = keepListed(untrack(() => selected), data.open);
		if (kept !== untrack(() => selected)) selected = kept;
	});
	const sender = new Sender(t);
	// Whoever selects something has read why nothing happened.
	$effect(() => {
		if (selected.length) untrack(() => (sender.problem = null));
	});
	const draft = keepDraft(
		'selection',
		() => $state.snapshot(selected),
		(stored: number[]) => (selected = stored.filter((game) => data.open.some((row) => row.game.id === game)))
	);

	/** The selection that was sent last. */
	let sent = $state<string | null>(null);
	const inOrder = (games: number[]) => games.toSorted((a, b) => a - b).join();

	const mark: SubmitFunction = (input) => {
		if (selected.length === 0) {
			sender.problem = { message: t.stats.selectFirst, field: null };
			return input.cancel();
		}
		const count = selected.length;
		if (!sender.busy) sent = inOrder(selected);
		const played = input.formData.get('played') === 'yes';
		return sender.send(async () => {
			await refreshAll();
			selected = [];
			await tick();
			// The list may have been the last thing here.
			focusIfLost();
			showToast(played ? t.stats.markedPlayed(count) : t.stats.markedNever(count));
		}, draft)(input);
	};
</script>

<LeaveGuard unsaved={selected.length > 0} onItsWay={() => sender.busy && inOrder(selected) === sent} onlyAnew />

<svelte:head><title>{t.common.pageTitle({ page: t.stats.title, app: appName })}</title></svelte:head>

{#snippet section(name: List, total: number)}
	<section aria-labelledby="{id}-{name}">
		<h2 id="{id}-{name}">{titles[name]}</h2>
		{#if name === 'open'}
			<p>{t.stats.openText}</p>
			{@render pick(SHORT)}
		{:else if total}
			<RankList rows={data[name].slice(0, SHORT)} winner={name === 'most'} />
		{:else}
			<p>{t.stats.allPlayed}</p>
		{/if}
		{#if total > SHORT}
			<div class="all">
				<Button href="/stats?list={name}" data-sveltekit-reset="false">{t.stats.showAll(total)}</Button>
			</div>
		{/if}
	</section>
{/snippet}

{#snippet pick(limit?: number)}
	<PickList
		rows={data.open.slice(0, limit)}
		bind:selected
		action="?/mark"
		submit={mark}
		busy={sender.busy}
		problem={sender.problem?.message}
		all={limit === undefined}
	/>
{/snippet}

<PageBar title={t.stats.title} />

{#if !hasGames}
	<EmptyState title={t.stats.emptyTitle} text={t.stats.emptyText}>
		{#snippet picture()}<Poster game={samplePoster('crown')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/games">{t.common.toGames}</Button>{/snippet}
	</EmptyState>
{:else}
	{#if !hasPlays}
		<EmptyState
			title={t.stats.firstPlayTitle}
			text={t.stats.firstPlayText}
		>
			{#snippet picture()}<Poster game={samplePoster('crown')} />{/snippet}
			{#snippet action()}<Button variant="primary" href="/diary/new">{t.diary.log}</Button>{/snippet}
		</EmptyState>
	{/if}
	<div class="lists">
		{#if hasPlays}{@render section('most', data.most.length)}{/if}
		{#if data.wins.length}
			<section aria-labelledby="{id}-wins">
				<h2 id="{id}-wins">{t.stats.wins}</h2>
				<p>{t.stats.winsText}</p>
				<ul>
					{#each data.wins as { id: player, name, value } (player)}
						<li><span>{name}</span> <span class="value">{value}</span></li>
					{/each}
				</ul>
			</section>
		{/if}
		{#if data.longest.length}{@render section('longest', data.longest.length)}{/if}
		<!-- “Every game has been on the table” is only true if no game without an answer is left either. -->
		{#if data.never.length || !data.open.length}{@render section('never', data.never.length)}{/if}
		{#if data.open.length}{@render section('open', data.open.length)}{/if}
	</div>
{/if}

{#if open}
	{#key open}
		<LinkedSheet title={titles[open]} back="/stats">
			{#snippet children()}
				{#if open === 'open'}{@render pick()}{:else if open}<RankList rows={data[open]} />{/if}
			{/snippet}
		</LinkedSheet>
	{/key}
{/if}

<style>
	.lists {
		display: grid;
		gap: var(--s6);
	}
	section {
		display: grid;
		align-content: start;
		gap: var(--s3);
		min-width: 0;
	}
	section > p {
		color: var(--muted);
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--s4);
		padding: var(--s3) 0;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	li span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li .value {
		flex: none;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	@media (min-width: 720px) {
		.lists {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
