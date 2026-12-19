<!-- Spiele mit Platz, Wert und Balken; ein Tipp öffnet das Spiel. Mit `winner` steht das erste groß in seinen Farben. -->
<script lang="ts">
	import GameRow from '#lib/games/GameRow.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { posterStyle } from '#lib/games/poster.js';
	import type { RankRow } from '#lib/games/statistics-rows.js';

	let { rows, winner = false }: { rows: RankRow[]; winner?: boolean } = $props();
</script>

<ul>
	{#each rows as { game, rank, value, share }, index (game.id)}
		{#if winner && index === 0}
			<li class="first">
				<a class="winner" href="/spiele/{game.id}" style={posterStyle(game)}>
					<Poster {game} size="gross" />
					<span class="text">
						<span>Platz {rank}</span>
						<b>
							{#each game.title.split(/\s+/) as word, n (n)}{n ? ' ' : ''}<span class="word">{word}</span>{/each}
						</b>
						<span>{value} gespielt</span>
					</span>
				</a>
			</li>
		{:else}
			<li>
				{#if rank !== null}<span class="rank">{rank}.</span>{/if}
				<GameRow {game} href="/spiele/{game.id}">
					{#if value}
						<span class="value">{value}</span>
						<span class="bar" data-testid="balken"><span style:width="{share}%"></span></span>
					{/if}
				</GameRow>
			</li>
		{/if}
	{/each}
</ul>

<style>
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.first {
		display: block;
		margin-bottom: var(--s2);
		/* Die Schrift richtet sich nach der Fläche, nicht nach dem Bildschirm: Ab 720 px stehen zwei nebeneinander. */
		container-type: inline-size;
	}
	.first + li {
		border-top: 0;
	}
	.rank {
		flex: none;
		min-width: 38px;
		padding-right: var(--s2);
		font-family: var(--font-display);
		font-size: 1.3125rem;
		font-weight: var(--display-weight);
	}
	.value {
		font-variant-numeric: tabular-nums;
	}
	.bar {
		overflow: hidden;
		margin-top: 6px;
		border-radius: var(--s1);
		background: var(--surface);
	}
	.bar span {
		display: block;
		height: var(--s2);
		border-radius: inherit;
		background: var(--brand);
	}
	.winner {
		display: grid;
		grid-template-columns: 42% minmax(0, 1fr);
		align-items: center;
		overflow: hidden;
		border-radius: var(--r-card);
		background: var(--bg);
		color: var(--ink);
		text-decoration: none;
	}
	.winner :global(.poster) {
		border-radius: 0;
	}
	.text {
		min-width: 0;
		padding: var(--s-row) var(--s4);
		overflow-wrap: anywhere;
	}
	.text > span {
		display: block;
	}
	b {
		display: block;
		margin: var(--s1) 0 var(--s2);
		font-family: var(--font-display);
		font-size: clamp(1.25rem, 9cqi - 5px, 1.875rem);
		font-weight: var(--display-weight);
		letter-spacing: -0.005em;
		line-height: 1.05;
	}
	/* Jedes Wort ist ein Kasten: Es rutscht ganz in die nächste Zeile und trennt sich nur, wenn es allein zu lang ist. */
	.word {
		display: inline-block;
		max-width: 100%;
		hyphens: auto;
	}
	@media (hover: hover) {
		.winner:hover b {
			text-decoration: underline;
			text-decoration-thickness: 2px;
		}
	}
</style>
