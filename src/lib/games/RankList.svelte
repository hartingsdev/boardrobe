<!-- Games with rank, value and bar; a tap opens the game. With `winner` the first one is large in its own colours. -->
<script lang="ts">
	import GameRow from '#lib/games/GameRow.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { posterStyle } from '#lib/games/poster.js';
	import Words from '#lib/games/Words.svelte';
	import type { RankRow } from '#lib/games/statistics-rows.js';
	import { useTexts } from '#lib/texts/context.js';

	const t = useTexts();

	let { rows, winner = false }: { rows: RankRow[]; winner?: boolean } = $props();
</script>

<ul>
	{#each rows as { game, rank, value, share }, index (game.id)}
		{#if winner && index === 0}
			<li class="first">
				<a class="winner" href="/games/{game.id}" style={posterStyle(game)}>
					<Poster {game} size="large" />
					<span class="text">
						<span>{t.stats.rank(rank ?? 0)}</span>
						<b><Words text={game.title} names /></b>
						<span>{value}</span>
					</span>
				</a>
			</li>
		{:else}
			<li>
				{#if rank !== null}<span class="rank">{t.stats.place(rank)}</span>{/if}
				<GameRow {game} href="/games/{game.id}">
					{#if value}
						<span class="value">{value}</span>
						<span class="bar" data-testid="bar"><span style:width="{share}%" style:--turn={Math.min(index, 8)}></span></span>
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
		/* The type size follows the area, not the screen: from 720 px two stand side by side. */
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
	@media (prefers-reduced-motion: no-preference) {
		.bar span {
			transform-origin: left;
			animation: grow 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) calc(var(--turn) * 45ms) backwards;
		}
		@keyframes grow {
			from {
				transform: scaleX(0);
			}
		}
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
		/* For `Words`. */
		container-type: inline-size;
		margin: var(--s1) 0 var(--s2);
		font-family: var(--font-display);
		font-size: clamp(1.25rem, 9cqi - 5px, 1.875rem);
		font-weight: var(--display-weight);
		letter-spacing: -0.005em;
		line-height: 1.05;
	}
	@media (hover: hover) {
		.winner:hover b {
			text-decoration: underline;
			text-decoration-thickness: 2px;
		}
	}
</style>
