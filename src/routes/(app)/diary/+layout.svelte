<!-- The diary; the forms lie above it as a sheet. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { byMonth, diaryHref, longDay, monthOf, PLAYS_STEP, shownPlays } from '#lib/games/diary.js';
	import { companyText, outcomeText, playsText, plusText, resultText } from '#lib/games/format.js';
	import GameRow from '#lib/games/GameRow.svelte';
	import MonthCalendar from '#lib/games/MonthCalendar.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { LayoutProps } from './$types';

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
		list?.querySelectorAll<HTMLElement>('li a')[before]?.focus({ preventScroll: true });
	});
</script>

<PageBar title="Diary">
	{#snippet action()}
		{#if data.plays.length}
			<Button variant="primary" href="/diary/new{query}" data-sveltekit-reset="false">Log a play</Button>
		{/if}
	{/snippet}
</PageBar>

{#if data.plays.length}
	<div class="months" bind:this={list}>
		{#each months as { month, title, plays }, index (month)}
			{@const count = counts.get(month) ?? plays.length}
			<section>
				<div>
					<h2 id="{id}-{index}">{title}</h2>
					<p>
						{playsText(count)}{count > plays.length
							? `, ${plays.length} of them in the list`
							: ''}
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
									<time datetime={play.playedOn}>{longDay(play.playedOn)}</time>{play.locationName
										? `, ${play.locationName}`
										: ''}
								</span>
								{#if play.players.length || play.guests.length}<span>with {companyText(play)}</span>{/if}
								{#if play.expansions.length}<span>{plusText(play)}</span>{/if}
								{#if resultText(play)}<span class="outcome">{resultText(play)}</span>{/if}
								{#if play.outcome}<span class="outcome">{outcomeText(play)}</span>{/if}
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
			Show older
		</Button>
	{/if}
{:else if data.hasGames}
	<EmptyState
		title="No play logged yet"
		text="Game and date are enough. Every play also adds to your stats."
	>
		{#snippet picture()}<Poster game={samplePoster('dice')} />{/snippet}
		{#snippet action()}
			<Button variant="primary" href="/diary/new" data-sveltekit-reset="false">Log a play</Button>
		{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title="No play logged yet"
		text="For that you first need a game on the shelf."
	>
		{#snippet picture()}<Poster game={samplePoster('dice')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/games">Go to your games</Button>{/snippet}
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
