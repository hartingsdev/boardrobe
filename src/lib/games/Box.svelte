<!-- Ein Spiel als Schachtel im Regal: je schwerer, desto dicker. -->
<script lang="ts">
	import { minutesText, playersText, ratingText, UNKNOWN } from '#lib/games/format.js';
	import Motif from '#lib/games/Motif.svelte';
	import { boxColor } from '#lib/games/motifs.js';
	import type { ShelfGame } from '#lib/games/shelves.js';

	interface Props {
		entry: ShelfGame;
		href: string;
		selected: boolean;
		/** Beim Wechsel der Auswahl: den Eintrag im Verlauf ersetzen. */
		replace: boolean;
		/** Gewählte Personenzahl, 0 für keine. */
		players: number;
		/** Standort, wenn das Spiel nicht am Hauptstandort steht. */
		elsewhere: string | null;
	}

	let { entry, href, selected, replace, players, elsewhere }: Props = $props();

	const { game, eff, votes } = $derived(entry);
	const color = $derived(boxColor(game));
	const advice = $derived(ratingText(votes, players));
	const playerRange = $derived(playersText(eff.minPlayers, eff.maxPlayers));
	const duration = $derived(minutesText(eff.minMinutes, eff.maxMinutes));
</script>

<a
	id="spiel-{game.id}"
	class={['box', eff.complexity]}
	style:--color="var(--accent-{color})"
	style:--on-color="var(--on-accent-{color})"
	{href}
	aria-current={selected ? 'true' : undefined}
	data-sveltekit-reset="false"
	data-sveltekit-replacestate={replace ? 'true' : 'false'}
>
	<span class="art"><Motif tags={game.tags} /></span>
	<span class="title">
		<b>{game.title}</b>
		{#if advice}<small>{advice}</small>{/if}
		{#if elsewhere}<small>Steht hier: {elsewhere}</small>{/if}
	</span>
	<span class="facts">
		<span>{playerRange === UNKNOWN ? 'Personen unbekannt' : `${playerRange} Pers.`}</span>
		<span>{duration === UNKNOWN ? 'Dauer unbekannt' : duration}</span>
	</span>
</a>

<style>
	.box {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 46px;
		padding: var(--s1) var(--s3);
		border-bottom: 1px solid var(--shade);
		background: var(--color);
		color: var(--on-color);
		line-height: 1.1;
		text-decoration: none;
	}
	.box:first-child {
		border-radius: var(--r-box) var(--r-box) 0 0;
	}
	.mittel {
		min-height: 56px;
	}
	.schwer {
		min-height: 70px;
	}
	.box[aria-current] {
		outline: 3px solid var(--ink);
		outline-offset: -3px;
	}
	.box:focus-visible {
		outline: 3px solid var(--on-color);
		outline-offset: -5px;
	}
	.art {
		flex: none;
		width: 50px;
		opacity: 0.75;
	}
	.title {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
	b {
		display: block;
		font-size: 1.25rem;
		font-weight: 750;
		font-stretch: var(--narrow);
	}
	small {
		display: block;
		margin-top: 2px;
		font-size: 0.8125rem;
		font-weight: 500;
	}
	.facts {
		flex: none;
		font-size: var(--text-small);
		font-variant-numeric: tabular-nums;
		line-height: 1.25;
		text-align: right;
		white-space: nowrap;
	}
	.facts span {
		display: block;
	}

	/* Schmales Brett: Der Titel braucht den Platz dringender als das Motiv. */
	@container (max-width: 270px) {
		.art {
			display: none;
		}
	}
</style>
