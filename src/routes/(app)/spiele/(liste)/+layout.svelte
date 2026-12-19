<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import AskCard from '#lib/games/AskCard.svelte';
	import {
		filterQuery,
		MINUTE_CHOICES,
		NO_FILTER,
		parseFilter,
		PLAYER_CHOICES,
		type GameFilter
	} from '#lib/games/filter.js';
	import PosterTile from '#lib/games/PosterTile.svelte';
	import PosterWall from '#lib/games/PosterWall.svelte';
	import { buildShelves } from '#lib/games/shelves.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const playerOptions = PLAYER_CHOICES.map((n) => ({ value: n, label: n ? String(n) : 'Alle' }));
	const minuteLabels: Record<number, string> = { 0: 'Egal', 30: '30 min', 60: '1 Std.', 120: '2 Std.' };
	const minuteOptions = MINUTE_CHOICES.map((n) => ({ value: n, label: minuteLabels[n] }));

	// Die Adresse ist die Ablage, dieser Wert führt: Beim schnellen Tippen hinkt sie hinterher.
	let filter = $state.raw(parseFilter(page.url.searchParams));
	let asking = $state(false);
	let heading = $state<HTMLElement>();
	/** Wie `covered` in ../../+layout.svelte: nur, bis das offene Spiel ein Dialog ist. */
	let ready = $state(false);
	onMount(() => void (ready = true));

	function setFilter(change: Partial<GameFilter>) {
		filter = { ...filter, ...change };
		void goto(page.url.pathname + filterQuery(filter), { replace: true, reset: false });
	}

	function reset() {
		setFilter(NO_FILTER);
		// Der Knopf verschwindet samt Fokus.
		heading?.focus({ preventScroll: true });
	}

	afterNavigate(({ type, from, to }) => {
		// Links, Zurück und Vorwärts bringen eigene Filter mit; `goto` kommt von hier.
		if (type === 'link' || type === 'popstate') filter = parseFilter(page.url.searchParams);
		// Nach dem Schließen eines Spiels geht es bei seinem Plakat weiter.
		const closed = to?.params?.id ? undefined : from?.params?.id;
		if (!closed || document.activeElement !== document.body) return;
		const tile = document.getElementById(`spiel-${closed}`);
		// Gelöscht, archiviert oder passt nicht mehr zum Filter: dann zur Überschrift, ohne zu ihr zu rollen.
		(tile ?? heading)?.focus({ preventScroll: true });
		// Zurück stellt die alte Stelle selbst her. Wer das Spiel direkt geöffnet hat, hatte noch keine.
		if (type === 'goto') tile?.scrollIntoView({ block: 'center' });
	});

	const main = $derived(data.locations.find((location) => location.isMain));
	const several = $derived(data.locations.length > 1);
	const names = $derived(new Map(data.locations.map(({ id, name }) => [id, name])));
	const shelves = $derived(
		buildShelves(data.games, {
			text: filter.text,
			players: filter.players || null,
			minutes: filter.minutes || null,
			locationId: filter.main && several && main ? main.id : null
		})
	);
	const found = $derived(shelves.reduce((sum, shelf) => sum + shelf.games.length, 0));
	const query = $derived(filterQuery(filter));
</script>

<div inert={!ready && page.params.id !== undefined}>
	{#if data.games.length}
		<h1 class="visually-hidden" tabindex="-1" bind:this={heading}>Spiele</h1>
		<div class="start">
			<AskCard games={data.games} onclick={() => (asking = true)} />
			<search>
				<Segmented
					plain
					label="Wie viele seid ihr?"
					options={playerOptions}
					bind:value={() => filter.players, (players) => setFilter({ players })}
				/>
				<Segmented
					label="Wie viel Zeit habt ihr?"
					options={minuteOptions}
					bind:value={() => filter.minutes, (minutes) => setFilter({ minutes })}
				/>
				<div class="row">
					<div class="text">
						<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
							<path d="M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0zM15.5 15.5L20 20" />
						</svg>
						<input
							type="search"
							aria-label="Spiel suchen"
							placeholder="Suchen"
							autocomplete="off"
							value={filter.text}
							oninput={(event) => setFilter({ text: event.currentTarget.value })}
						/>
					</div>
					{#if several && main}
						<Toggle
							slider
							label="Nur {main.name}"
							bind:pressed={() => filter.main, (main) => setFilter({ main })}
						/>
					{/if}
				</div>
			</search>
		</div>

		<p class="visually-hidden" aria-live="polite">{found === 1 ? '1 Treffer' : `${found} Treffer`}</p>
		<div class="walls">
			{#each shelves as shelf (shelf.key)}
				<PosterWall title={shelf.title} count={shelf.games.length}>
					{#each shelf.games as game (game.id)}
						{@const { id, locationId } = game}
						<PosterTile
							{game}
							href="/spiele/{id}{query}"
							players={filter.players}
							elsewhere={locationId !== null && locationId !== main?.id
								? (names.get(locationId) ?? null)
								: null}
						/>
					{/each}
				</PosterWall>
			{:else}
				<EmptyState title="Dazu passt kein Spiel" text="Ändere Personenzahl, Zeit oder Suche.">
					{#snippet action()}<Button onclick={reset}>Auswahl zurücksetzen</Button>{/snippet}
				</EmptyState>
			{/each}
		</div>
	{:else}
		<div class="page-head"><h1 tabindex="-1" bind:this={heading}>Spiele</h1></div>
	{/if}
</div>

{@render children()}

<Sheet bind:open={asking} title="Was spielen wir?">
	<p>Vorschläge kommen im nächsten Schritt. Bis dahin helfen dir die Filter.</p>
</Sheet>

<style>
	.start {
		display: grid;
		gap: 22px;
		margin-bottom: 30px;
	}
	search {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s3);
		align-content: space-between;
		min-width: 0;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.text {
		position: relative;
		flex: 1;
		min-width: 108px;
	}
	.text input {
		padding: 0 var(--s1) 0 42px;
	}
	/* Solange nichts drin steht, soll der Platz des Löschknopfs am schmalen Bildschirm nicht „Suchen“ abschneiden. */
	.text input:placeholder-shown::-webkit-search-cancel-button {
		display: none;
	}
	svg {
		position: absolute;
		top: calc((var(--control) - 24px) / 2);
		left: 12px;
		color: var(--muted);
		pointer-events: none;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.walls {
		display: grid;
		gap: var(--s6);
	}

	@media (min-width: 1100px) {
		.start {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 36px;
			margin-bottom: 26px;
		}
	}
</style>
