<!-- Das Tagebuch; die Formulare liegen als Blatt darüber. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { byMonth, diaryHref, longDay, monthOf, PLAYS_STEP, shownPlays } from '#lib/games/diary.js';
	import GameRow from '#lib/games/GameRow.svelte';
	import MonthCalendar from '#lib/games/MonthCalendar.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const months = $derived(byMonth(data.plays));
	/** Das Spiel jedes Tages und die Partien je Monat: vollständig, auch wenn die Liste noch nicht alle zeigt. */
	const gameOfDay = $derived(new Map(data.days.map(({ day, gameId }) => [day, gameId])));
	const counts = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const { day, count } of data.days) counts.set(monthOf(day), (counts.get(monthOf(day)) ?? 0) + count);
		return counts;
	});
	const shown = $derived(shownPlays(page.url));
	const query = $derived(shown === PLAYS_STEP ? '' : `?anzahl=${shown}`);
	const id = $props.id();

	let list = $state<HTMLElement>();

	// „Ältere anzeigen“ verschwindet oder rutscht nach unten: weiter bei der ersten neuen Partie.
	afterNavigate(async ({ type, from }) => {
		if (type !== 'link' || from?.url?.pathname !== '/tagebuch' || page.url.pathname !== '/tagebuch') return;
		const before = shownPlays(from.url);
		if (before >= shown) return;
		await tick();
		list?.querySelectorAll<HTMLElement>('li a')[before]?.focus({ preventScroll: true });
	});
</script>

<div class="page-head">
	<h1>Tagebuch</h1>
	{#if data.plays.length}<Button variant="primary" href="/tagebuch/neu{query}">Partie eintragen</Button>{/if}
</div>

{#if data.plays.length}
	<div class="months" bind:this={list}>
		{#each months as { month, title, plays }, index (month)}
			{@const count = counts.get(month) ?? plays.length}
			<section>
				<div>
					<h2 id="{id}-{index}">{title}</h2>
					<p>
						{count === 1 ? '1 Partie' : `${count} Partien`}{count > plays.length
							? `, ${plays.length} davon in der Liste`
							: ''}
					</p>
					<MonthCalendar {month} today={data.today} gameOn={(day) => data.posters[gameOfDay.get(day) ?? 0]} />
				</div>
				<ul aria-labelledby="{id}-{index}">
					{#each plays as play (play.id)}
						<li>
							<GameRow
								game={data.posters[play.game.id]}
								href="/tagebuch/{play.id}{query}"
								data-sveltekit-reset="false"
							>
								<span>
									<time datetime={play.playedOn}>{longDay(play.playedOn)}</time>{play.locationName
										? `, ${play.locationName}`
										: ''}
								</span>
								{#if play.players.length}<span>mit {play.players.map(({ name }) => name).join(', ')}</span>{/if}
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
			Ältere anzeigen
		</Button>
	{/if}
{:else if data.hasGames}
	<EmptyState
		title="Noch keine Partie eingetragen"
		text="Spiel und Datum genügen. Mit jeder Partie füllt sich auch die Statistik."
	>
		{#snippet picture()}<Poster game={samplePoster('wuerfel')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/tagebuch/neu">Partie eintragen</Button>{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title="Noch keine Partie eingetragen"
		text="Dafür brauchst du zuerst ein Spiel im Regal."
	>
		{#snippet picture()}<Poster game={samplePoster('wuerfel')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/spiele">Zu den Spielen</Button>{/snippet}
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
