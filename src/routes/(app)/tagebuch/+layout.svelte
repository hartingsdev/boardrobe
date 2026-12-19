<!-- Das Tagebuch; die Formulare liegen als Blatt darüber. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { byMonth, diaryHref, PLAYS_STEP, shortDay, shownPlays } from '#lib/games/diary.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const months = $derived(byMonth(data.plays));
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
		{#each months as { title, plays }, index (title)}
			<section>
				<h2 id="{id}-{index}">{title}</h2>
				<ul aria-labelledby="{id}-{index}">
					{#each plays as play (play.id)}
						{@const people = play.players.map(({ name }) => name).join(', ')}
						<li>
							<a href="/tagebuch/{play.id}{query}" data-sveltekit-reset="false">
								<time datetime={play.playedOn}>{shortDay(play.playedOn)}</time>
								<span class="entry" style:--color="var(--accent-{play.color})">
									<b>{play.game.title}</b>
									{#if play.locationName || people}
										<span>{[play.locationName, people && `mit ${people}`].filter(Boolean).join(', ')}</span>
									{/if}
									{#if play.note}<span class="note">{play.note}</span>{/if}
								</span>
							</a>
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
		{#snippet action()}<Button variant="primary" href="/tagebuch/neu">Partie eintragen</Button>{/snippet}
	</EmptyState>
{:else}
	<EmptyState
		title="Noch keine Partie eingetragen"
		text="Dafür brauchst du zuerst ein Spiel im Regal."
	>
		{#snippet action()}<Button variant="primary" href="/spiele">Zu den Spielen</Button>{/snippet}
	</EmptyState>
{/if}

{@render children()}

<style>
	.months {
		display: grid;
		gap: var(--s5);
		max-width: 44rem;
		margin-bottom: var(--s5);
	}
	section {
		min-width: 0;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		border-bottom: 1px solid var(--line);
	}
	a {
		display: grid;
		grid-template-columns: 4rem minmax(0, 1fr);
		gap: var(--s3);
		padding: var(--s3) 0;
		color: inherit;
		text-decoration: none;
	}
	time {
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.entry {
		padding-left: var(--s2);
		border-left: 6px solid var(--color);
		overflow-wrap: anywhere;
	}
	b {
		display: block;
	}
	.entry span {
		display: block;
		color: var(--muted);
		font-size: var(--text-small);
	}
	.entry .note {
		color: inherit;
		white-space: pre-line;
	}
	@media (hover: hover) {
		a:hover b {
			text-decoration: underline;
		}
	}
</style>
