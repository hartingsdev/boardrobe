<!--
	A month as a calendar, Monday first. Days with plays show the picture of the game, today is outlined.
	Screen readers do not get it: the plays are in the list beside it.
-->
<script lang="ts">
	import { monthGrid } from '#lib/games/diary.js';
	import Poster from '#lib/games/Poster.svelte';
	import type { PosterGame } from '#lib/shared/poster-source.js';
	import { useTexts } from '#lib/texts/context.js';

	const t = useTexts();

	interface Props {
		/** `YYYY-MM` */
		month: string;
		/** The game of a day `YYYY-MM-DD`, if something was played. */
		gameOn: (day: string) => PosterGame | undefined;
		/** Today's date in Europe/Berlin. */
		today: string;
	}

	let { month, gameOn, today }: Props = $props();

	const grid = $derived(monthGrid(month));
</script>

<div class="calendar" aria-hidden="true" data-testid="calendar">
	{#each t.formats.weekdays as name (name)}<span class="name">{name}</span>{/each}
	{#each { length: grid.blanks }}<span></span>{/each}
	{#each grid.days as day, index (day)}
		{@const game = gameOn(day)}
		<span class={['day', game && 'played', day === today && 'today']} data-testid={day === today ? 'today' : undefined}>
			{#if game}<Poster {game} fill />{:else}{index + 1}{/if}
		</span>
	{/each}
</div>

<style>
	.calendar {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: var(--s1);
		max-width: 420px;
		color: var(--muted);
		font-size: var(--text-tiny);
		font-variant-numeric: tabular-nums;
	}
	.name {
		padding: 10px 0;
		font-weight: 600;
		line-height: 1.45;
		text-align: center;
	}
	.day {
		display: grid;
		place-items: center;
		aspect-ratio: 1;
		min-width: 0;
		border-radius: var(--r-image);
	}
	.played {
		overflow: hidden;
	}
	.today {
		outline: 2px solid var(--brand);
		outline-offset: -2px;
		color: var(--ink);
		font-weight: 700;
	}
	/* Around the picture, with a gap: on a red poster the border would not stand out otherwise. */
	.today.played {
		outline-offset: 1px;
	}
</style>
