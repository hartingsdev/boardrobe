<!-- The diary; the forms lie above it as a sheet. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { byMonth, diaryHref, monthOf, PLAYS_STEP, shownPlays } from '#lib/games/diary.js';
	import { outcomeText } from '#lib/games/format.js';
	import GameRow from '#lib/games/GameRow.svelte';
	import MonthCalendar from '#lib/games/MonthCalendar.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { LayoutProps } from './$types';

	const t = useTexts();

	let { data, children }: LayoutProps = $props();

	const months = $derived(byMonth(data.plays));
	/** The game of each day and the plays per month: complete, even if the list does not show all of them yet. */
	const gameOfDay = $derived(new Map(data.days.map(({ day, gameId }) => [day, gameId])));
	const counts = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const { day, count } of data.days) counts.set(monthOf(day), (counts.get(monthOf(day)) ?? 0) + count);
		return counts;
	});
	const shown = $derived(shownPlays(page.url));
	const query = $derived(shown === PLAYS_STEP ? '' : `?count=${shown}`);
	const id = $props.id();

	let list = $state<HTMLElement>();

	// “Show older” disappears or moves down: continue at the first new play.
	afterNavigate(async ({ type, from }) => {
		if (type !== 'link' || from?.url?.pathname !== '/diary' || page.url.pathname !== '/diary') return;
		const before = shownPlays(from.url);
		if (before >= shown) return;
		await tick();
		const first = list?.querySelectorAll<HTMLElement>('li a')[before];
		first?.focus({ preventScroll: true });
		// If it begins a month, a heading and a calendar have pushed it down.
		first?.scrollIntoView({ block: 'nearest' });
	});
</script>

<PageBar title={t.diary.title}>
	{#snippet action()}
		{#if data.plays.length}
			<Button variant="primary" href="/diary/new{query}" data-sveltekit-reset="false" aria-label={t.diary.log}>{t.diary.logShort}</Button>
		{/if}
	{/snippet}
</PageBar>

{#if data.plays.length}
	<div class="months" bind:this={list}>
		{#each months as { month, plays }, index (month)}
			{@const count = counts.get(month) ?? plays.length}
			<section>
				<div>
					<h2 id="{id}-{index}">{t.formats.month(`${month}-01`)}</h2>
					<p>
						{t.diary.month({ plays: count, listed: plays.length })}
					</p>
					<MonthCalendar {month} today={data.today} gameOn={(day) => data.posters[gameOfDay.get(day) ?? 0]} />
				</div>
				<ul aria-labelledby="{id}-{index}">
					{#each plays as play (play.id)}
						<li>
							<GameRow
								game={data.posters[play.game.id]}
								href="/diary/{play.id}{query}"
								data-sveltekit-reset="false"
							>
								<span>
									<time datetime={play.playedOn}>{t.diary.day(play.playedOn)}</time>{play.locationName
										? `, ${play.locationName}`
										: ''}
								</span>
								{#if play.company}<span>{t.plays.withCompany(play.company)}</span>{/if}
								{#if play.expansions.length}<span>{t.plays.expansionsUsed(play.expansions.map(({ name }) => name))}</span>{/if}
								{#if play.result}<span class="outcome">{play.result}</span>{/if}
								{#if play.outcome}<span class="outcome">{outcomeText(t, play)}</span>{/if}
								{#if play.note}<span class="note">{play.note}</span>{/if}
							</GameRow>
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
	{#if data.total > data.plays.length}
		<Button href={diaryHref(shown + PLAYS_STEP)} data-sveltekit-reset="false" data-sveltekit-replacestate>
			{t.diary.showOlder}
		</Button>
	{/if}
{:else if data.hasGames}
	<EmptyState
		title={t.diary.emptyTitle}
		text={t.diary.emptyText}
	>
		{#snippet picture()}<Poster game={samplePoster('dice')} />{/snippet}
		{#snippet action()}
			<Button variant="primary" href="/diary/new" data-sveltekit-reset="false">{t.diary.log}</Button>
		{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title={t.diary.emptyTitle}
		text={t.diary.noGameText}
	>
		{#snippet picture()}<Poster game={samplePoster('dice')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/games">{t.common.toGames}</Button>{/snippet}
	</EmptyState>
{/if}

{@render children()}

<style>
	.months {
		display: grid;
		gap: var(--s6);
		margin-bottom: var(--s5);
	}
	section {
		min-width: 0;
	}
	p {
		margin-bottom: var(--s1);
		color: var(--muted);
	}
	ul {
		margin-top: var(--s-row);
		padding: 0;
		list-style: none;
	}
	li {
		min-width: 0;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.outcome {
		color: var(--ink);
	}
	.note {
		color: inherit;
		white-space: pre-line;
	}

	@media (min-width: 720px) {
		section {
			display: grid;
			grid-template-columns: 320px minmax(0, 1fr);
			gap: var(--s-column);
			align-items: start;
		}
		ul {
			margin: 0;
		}
	}
	@media (min-width: 1100px) {
		ul {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: var(--s-column);
		}
		li:nth-child(2) {
			border-top: 0;
		}
	}
</style>
