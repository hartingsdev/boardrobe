<!-- Spiele mit Platz, Wert und Balken; ein Tipp öffnet das Spiel. -->
<script lang="ts">
	import type { RankRow } from '#lib/games/statistics-rows.js';

	let { rows }: { rows: RankRow[] } = $props();

	const ranked = $derived(rows.some(({ rank }) => rank !== null));
</script>

<ul class:ranked>
	{#each rows as { id, title, rank, value, share } (id)}
		<li>
			{#if rank !== null}<span class="rank">{rank}.</span>{/if}
			<a href="/spiele/{id}">
				<b>{title}</b>
				{#if value}
					<span class="value">{value}</span>
					<span class="bar" data-testid="balken">
						<span style:width="{share}%"></span>
					</span>
				{/if}
			</a>
		</li>
	{/each}
</ul>

<style>
	ul {
		display: grid;
		gap: 3px;
		padding: 0;
		list-style: none;
	}
	.ranked li {
		display: grid;
		grid-template-columns: 2rem minmax(0, 1fr);
		align-items: center;
	}
	.rank {
		font-family: var(--font-display);
		font-weight: var(--display-weight);
		font-size: var(--text-strong);
		font-variant-numeric: tabular-nums;
	}
	a {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		align-content: center;
		justify-content: space-between;
		gap: var(--s1) var(--s3);
		min-height: var(--control);
		padding: var(--s1) 0;
		color: inherit;
		text-decoration: none;
	}
	b {
		flex: 1;
		min-width: 0;
		font-size: var(--text-strong);
		line-height: 1.15;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
	.value {
		font-variant-numeric: tabular-nums;
	}
	.bar {
		flex-basis: 100%;
		overflow: hidden;
		border-radius: var(--s1);
		background: var(--surface);
	}
	.bar span {
		display: block;
		height: var(--s2);
		border-radius: inherit;
		background: var(--brand);
	}
	@media (hover: hover) {
		a:hover b {
			text-decoration: underline;
		}
	}
</style>
