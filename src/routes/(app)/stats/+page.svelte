<script lang="ts">
	import { untrack } from 'svelte';
	import type { SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { gamesText } from '#lib/games/format.js';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import PickList from '#lib/games/PickList.svelte';
	import RankList from '#lib/games/RankList.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepListed } from '#lib/games/statistics-rows.js';
	import { keepDraft } from '#lib/games/submit.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../nav.js';

	let { data }: PageProps = $props();

	const SHORT = 5;
	const titles = {
		most: 'Most played',
		longest: 'Not played for a while',
		never: 'Never played',
		open: 'No play logged yet'
	};
	type List = keyof typeof titles;

	const id = $props.id();
	/** The full list that is open as a sheet, from the address. */
	const open = $derived.by(() => {
		const name = page.url.searchParams.get('list') ?? '';
		return Object.hasOwn(titles, name) ? (name as List) : null;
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
	const sender = new Sender();
	const draft = keepDraft(
		'selection',
		() => $state.snapshot(selected),
		(stored: number[]) => (selected = stored.filter((game) => data.open.some((row) => row.game.id === game)))
	);

	const mark: SubmitFunction = (input) => {
		if (selected.length === 0) {
			showToast('Select some games first.');
			return input.cancel();
		}
		const count = gamesText(selected.length);
		const played = input.formData.get('played') === 'yes';
		return sender.send(async () => {
			await refreshAll();
			selected = [];
			showToast(`${count}: ${played ? 'played before' : 'never played'}`);
		}, draft)(input);
	};
</script>

<svelte:head><title>Stats – {appName}</title></svelte:head>

{#snippet section(name: List, total: number)}
	<section aria-labelledby="{id}-{name}">
		<h2 id="{id}-{name}">{titles[name]}</h2>
		{#if name === 'open'}
			<p>Select games and say whether you had already played them before you started using the app.</p>
			{@render pick(SHORT)}
		{:else if total}
			<RankList rows={data[name].slice(0, SHORT)} winner={name === 'most'} />
		{:else}
			<p>Every game has been on the table.</p>
		{/if}
		{#if total > SHORT}
			<div class="all">
				<Button href="/stats?list={name}" data-sveltekit-reset="false">Show all {total} games</Button>
			</div>
		{/if}
	</section>
{/snippet}

{#snippet pick(limit?: number)}
	{#if sender.problem}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
	<PickList
		rows={data.open.slice(0, limit)}
		bind:selected
		action="?/mark"
		submit={mark}
		busy={sender.busy}
		all={limit === undefined}
	/>
{/snippet}

<PageBar title="Stats" />

{#if !hasGames}
	<EmptyState title="Nothing to count yet" text="Add a game first, then log your first play.">
		{#snippet picture()}<Poster game={samplePoster('crown')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/games">Go to your games</Button>{/snippet}
	</EmptyState>
{:else}
	{#if !hasPlays}
		<EmptyState
			title="Log your first play"
			text="Then you will see here what you play most and what has been waiting on the shelf for a long time."
		>
			{#snippet picture()}<Poster game={samplePoster('crown')} />{/snippet}
			{#snippet action()}<Button variant="primary" href="/diary/new">Log a play</Button>{/snippet}
		</EmptyState>
	{/if}
	<div class="lists">
		{#if hasPlays}{@render section('most', data.most.length)}{/if}
		{#if data.wins.length}
			<section aria-labelledby="{id}-wins">
				<h2 id="{id}-wins">Who won</h2>
				<p>Plays won, out of everybody’s own plays with a recorded result.</p>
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
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
	@media (min-width: 720px) {
		.lists {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
