<!-- Ein Spiel als Schachtel im Regal: je schwerer, desto dicker. -->
<script lang="ts">
	import { minutesText, playersText, ratingText, UNKNOWN } from '#lib/games/format.js';
	import Motif from '#lib/games/Motif.svelte';
	import { boxColor } from '#lib/games/motifs.js';
	import { imageUrl } from '#lib/games/picture.js';
	import type { Game } from '#lib/games/types.js';

	interface Props {
		game: Game;
		href: string;
		selected: boolean;
		/** Beim Wechsel der Auswahl: den Eintrag im Verlauf ersetzen. */
		replace: boolean;
		/** Gewählte Personenzahl, 0 für keine. */
		players: number;
		/** Standort, wenn das Spiel nicht am Hauptstandort steht. */
		elsewhere: string | null;
	}

	let { game, href, selected, replace, players, elsewhere }: Props = $props();

	const color = $derived(boxColor(game));
	const advice = $derived(ratingText(game, players));
	const playerRange = $derived(playersText(game.minPlayers, game.maxPlayers));
	const duration = $derived(minutesText(game.minMinutes, game.maxMinutes));
	/** Das eigene Bild, sonst das gezeichnete Motiv am selben Platz; auch dann, wenn das Bild nicht lädt. */
	const url = $derived(imageUrl(game, 'klein'));
	let failed = $state<string | null>(null);
	const picture = $derived(url !== failed ? url : null);
</script>

<a
	id="spiel-{game.id}"
	class={['box', game.complexity]}
	style:--color="var(--accent-{color})"
	style:--on-color="var(--on-accent-{color})"
	{href}
	aria-current={selected ? 'true' : undefined}
	data-sveltekit-reset="false"
	data-sveltekit-replacestate={replace ? 'true' : 'false'}
>
	<span class={['art', picture && 'photo']}>
		{#if picture}
			<!-- Der Titel steht daneben; das Bild schmückt nur. -->
			<img src={picture} alt="" loading="lazy" decoding="async" onerror={() => (failed = url)} />
		{:else}
			<Motif tags={game.tags} />
		{/if}
	</span>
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
	/* Auswahl: ein Rahmen in der Schachtel, in deren Schriftfarbe. */
	.box[aria-current] {
		position: relative;
	}
	.box[aria-current]::after {
		position: absolute;
		inset: 1px;
		border: 3px solid var(--on-color);
		content: '';
		pointer-events: none;
	}
	/* Fokus: zweifarbig um die Schachtel herum, so hebt sich auf jeder Farbe einer der Ringe ab. */
	.box:focus-visible {
		position: relative;
		z-index: 1;
		outline: 3px solid var(--ink);
		box-shadow: inset 0 0 0 2px var(--bg);
	}
	.art {
		flex: none;
		width: 50px;
		opacity: 0.75;
	}
	/* Ein eigenes Bild steht am selben Platz wie das Motiv, aber nicht abgedunkelt. */
	.photo {
		opacity: 1;
	}
	.photo img {
		display: block;
		width: 100%;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--r-box);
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
	/* Am schmalsten Bildschirm sollen die Angaben umbrechen dürfen, damit dem Titel Platz bleibt: Sonst steht
	   er buchstabenweise untereinander, wenn die Spielerzahl fehlt und das Spiel an einem anderen Ort steht. */
	@media (max-width: 400px) {
		.facts {
			max-width: 8em;
			white-space: normal;
		}
	}
</style>
