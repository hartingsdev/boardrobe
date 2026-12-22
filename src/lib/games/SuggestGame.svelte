<!--
	Content of the sheet “What shall we play?”: the questions about the evening and below them exactly one game that
	suits it. It answers at once, so no tap is needed just to ask. What was passed over stays away until the sheet
	is closed, because the sheet creates its content anew each time.
-->
<script lang="ts">
	import { minuteOptions, playerOptions, type GameFilter } from '#lib/games/filter.js';
	import { todayInBerlin } from '#lib/shared/dates.js';
	import Poster from '#lib/games/Poster.svelte';
	import { obstacle, obstacleText, reasonText, suggestions } from '#lib/games/suggest.js';
	import type { Game } from '#lib/shared/types.js';
	import Words from '#lib/games/Words.svelte';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';

	const t = useTexts();

	interface Props {
		games: Game[];
		/** Day of the last play by id of the game. */
		lastPlayed: Map<number, string>;
		/** Offered from two on. */
		locations: { id: number; name: string; isMain: boolean }[];
		/** The choices of the games view, to begin with. */
		filter: GameFilter;
	}

	let { games, lastPlayed, locations, filter }: Props = $props();

	// Deliberately only the choices at the moment of opening: what is asked here does not filter the collection.
	// svelte-ignore state_referenced_locally
	let players = $state(filter.players);
	// svelte-ignore state_referenced_locally
	let minutes = $state(filter.minutes);
	/**
	 * 0 means “any”, as in the filters. Regardless of the games view it starts with the main location: usually you
	 * play where most of the games are.
	 */
	// svelte-ignore state_referenced_locally
	let locationId = $state(locations.find(({ isMain }) => isMain)?.id ?? 0);
	let passed = $state.raw<number[]>([]);

	const today = todayInBerlin(new Date());
	/** Drawn once per game, so that the suggestion does not jump when an answer is changed and changed back. */
	const draws = new Map<number, number>();
	function chance({ id }: Game): number {
		const draw = draws.get(id) ?? Math.random();
		draws.set(id, draw);
		return draw;
	}

	const evening = $derived({
		players: players || null,
		minutes: minutes || null,
		locationId: (locations.length > 1 && locationId) || null
	});
	const place = $derived(locations.find(({ id }) => id === locationId)?.name ?? '');
	const fitting = $derived(suggestions(games, evening, { lastPlayed, today }, chance));
	const current = $derived(fitting.find(({ game }) => !passed.includes(game.id)));

	function next() {
		passed = current ? [...passed, current.game.id] : [];
	}
</script>

<div class="questions">
	<Segmented plain label={t.games.askPlayers} options={playerOptions(t)} bind:value={players} />
	<Segmented label={t.games.askMinutes} options={minuteOptions(t)} bind:value={minutes} />
	{#if locations.length > 1}
		<!-- In one row: on a small phone every line above pushes the suggestion out of view. -->
		<label>
			{t.suggest.askLocation}
			<select bind:value={locationId}>
				{#each locations as { id, name } (id)}<option value={id}>{name}</option>{/each}
				<option value={0}>{t.suggest.anyLocation}</option>
			</select>
		</label>
	{/if}
</div>

<div class="answer" aria-live="polite">
	{#if current}
		{@const { game, missing } = current}
		{#key game.id}
			<div class="game">
				<span class="picture"><Poster {game} /></span>
				<div class="text">
					<h3><Words text={game.title} names /></h3>
					<p>{reasonText(t, game, evening, lastPlayed.get(game.id) ?? null, today)}</p>
					{#if missing.length}<p class="missing">{t.suggest.missing(missing)}</p>{/if}
				</div>
			</div>
		{/key}
	{:else if fitting.length}
		<h3>{fitting.length === 1 ? t.suggest.onlyOne : t.suggest.noMore}</h3>
		<p>{t.suggest.noMoreText}</p>
	{:else}
		<h3>{t.suggest.none}</h3>
		<p>{obstacleText(t, obstacle(games, evening), evening, place)}</p>
	{/if}
</div>

{#if fitting.length}
	<div class="actions">
		{#if current}
			<Button variant="primary" href="/diary/new?game={current.game.id}">{t.suggest.play}</Button>
		{/if}
		<!-- One and the same button, so that the focus stays on it after the last game. -->
		<Button onclick={next}>{current ? t.suggest.another : t.suggest.startAgain}</Button>
	</div>
{/if}

<style>
	.questions {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s3);
	}
	label {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--s3);
		align-items: center;
		font-weight: 650;
	}
	select {
		font-weight: 400;
		text-overflow: ellipsis;
	}
	.answer {
		margin-top: var(--s4);
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	.game {
		display: grid;
		grid-template-columns: minmax(96px, 34%) minmax(0, 1fr);
		gap: var(--s4);
		align-items: center;
	}
	.picture {
		display: block;
		border-radius: var(--r-image);
		box-shadow: var(--shadow-print);
	}
	.text {
		min-width: 0;
		/* For `Words`. */
		container-type: inline-size;
	}
	h3 {
		margin-bottom: var(--s1);
		font-family: var(--font-display);
		font-size: var(--text-big);
		font-weight: var(--display-weight);
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.missing {
		margin-top: var(--s2);
		color: var(--muted);
		font-size: var(--text-small);
	}
	.actions {
		/* Stays visible in the sheet, however long the title is: as in the form for a play. */
		position: sticky;
		bottom: 0;
		display: flex;
		gap: var(--s2);
		padding-top: var(--s4);
		background: var(--bg);
		/* Also covers the bottom padding of the sheet and, at the sides, the shadow of the poster. */
		box-shadow:
			0 calc(var(--s5) + env(safe-area-inset-bottom)) var(--bg),
			calc(-1 * var(--s3)) 0 var(--bg),
			var(--s3) 0 var(--bg),
			calc(-1 * var(--s3)) var(--s5) var(--bg),
			var(--s3) var(--s5) var(--bg);
	}
	/* Both fit in one row even at 320 px. */
	.actions > :global(.button) {
		flex: 1 1 auto;
		padding-inline: var(--s3);
	}

	/* The next poster is put down like a card. */
	@media (prefers-reduced-motion: no-preference) {
		.picture {
			animation: deal 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
		}
	}
	@keyframes deal {
		from {
			translate: 0 var(--s3);
			rotate: 2.5deg;
			opacity: 0;
		}
	}
</style>
