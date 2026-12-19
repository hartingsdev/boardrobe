<!--
	Ein Monat als Kalender, Montag zuerst. Tage mit Partien zeigen das Bild des Spiels, heute ist umrandet.
	Vorleseprogramme bekommen ihn nicht: Die Partien stehen in der Liste daneben.
-->
<script lang="ts">
	import { monthGrid, WEEKDAYS } from '#lib/games/diary.js';
	import Poster from '#lib/games/Poster.svelte';
	import type { PosterGame } from '#lib/games/poster.js';

	interface Props {
		/** `JJJJ-MM` */
		month: string;
		/** Das Spiel eines Tages `JJJJ-MM-TT`, wenn gespielt wurde. */
		gameOn: (day: string) => PosterGame | undefined;
		/** Der heutige Tag in Europe/Berlin. */
		today: string;
	}

	let { month, gameOn, today }: Props = $props();

	const grid = $derived(monthGrid(month));
</script>

<div class="calendar" aria-hidden="true" data-testid="kalender">
	{#each WEEKDAYS as name (name)}<span class="name">{name}</span>{/each}
	{#each { length: grid.blanks }}<span></span>{/each}
	{#each grid.days as day, index (day)}
		{@const game = gameOn(day)}
		<span class={['day', game && 'played', day === today && 'today']} data-testid={day === today ? 'heute' : undefined}>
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
	/* Um das Bild herum, mit einem Spalt: Auf einem roten Plakat fiele der Rand sonst nicht auf. */
	.today.played {
		outline-offset: 1px;
	}
</style>
