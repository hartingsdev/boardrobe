<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import Box from '#lib/games/Box.svelte';
	import { effective } from '#lib/games/effective.js';
	import {
		filterQuery,
		MINUTE_CHOICES,
		parseFilter,
		PLAYER_CHOICES,
		type GameFilter
	} from '#lib/games/filter.js';
	import Shelf from '#lib/games/Shelf.svelte';
	import { buildShelves } from '#lib/games/shelves.js';
	import Button from '#lib/ui/Button.svelte';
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

	function setFilter(change: Partial<GameFilter>) {
		filter = { ...filter, ...change };
		void goto(page.url.pathname + filterQuery(filter), { replace: true, reset: false });
	}

	afterNavigate(({ type, from, to }) => {
		// Links, Zurück und Vorwärts bringen eigene Filter mit; `goto` kommt von hier.
		if (type === 'link' || type === 'popstate') filter = parseFilter(page.url.searchParams);
		// Nach dem Schließen der Details geht es bei der Schachtel weiter.
		const closed = to?.params?.id ? undefined : from?.params?.id;
		if (closed && document.activeElement === document.body) {
			document.getElementById(`spiel-${closed}`)?.focus({ preventScroll: true });
		}
	});

	const main = $derived(data.locations.find((location) => location.isMain));
	const several = $derived(data.locations.length > 1);
	const names = $derived(new Map(data.locations.map(({ id, name }) => [id, name])));
	const entries = $derived(
		data.games.map(({ game, bgg }) => ({ game, eff: effective(game, bgg), votes: bgg?.votes ?? null }))
	);
	const shelves = $derived(
		buildShelves(entries, {
			text: filter.text,
			players: filter.players || null,
			minutes: filter.minutes || null,
			locationId: filter.main && several && main ? main.id : null
		})
	);
	const found = $derived(shelves.reduce((sum, shelf) => sum + shelf.games.length, 0));
	const selected = $derived(page.params.id ? Number(page.params.id) : null);
	const query = $derived(filterQuery(filter));
</script>

<div class="page-head">
	<h1>Spiele</h1>
	{#if entries.length}
		<Button variant="outline" onclick={() => (asking = true)}>
			<svg viewBox="0 0 22 22" width="20" height="20" aria-hidden="true">
				<path d="M3 4h16v11H10l-4 4v-4H3z" />
			</svg>
			Was spielen wir?
		</Button>
	{/if}
</div>

{#if entries.length}
	<search>
		<div class="filters">
			<input
				type="search"
				aria-label="Spiel suchen"
				placeholder="Spiel suchen"
				autocomplete="off"
				value={filter.text}
				oninput={(event) => setFilter({ text: event.currentTarget.value })}
			/>
			<Segmented
				label="Wie viele seid ihr?"
				options={playerOptions}
				bind:value={() => filter.players, (players) => setFilter({ players })}
			/>
			<Segmented
				label="Wie viel Zeit habt ihr?"
				options={minuteOptions}
				bind:value={() => filter.minutes, (minutes) => setFilter({ minutes })}
			/>
			{#if several && main}
				<Toggle
					label="Nur Spiele am Standort {main.name}"
					bind:pressed={() => filter.main, (main) => setFilter({ main })}
				/>
			{/if}
		</div>
	</search>

	<p class="visually-hidden" aria-live="polite">{found === 1 ? '1 Treffer' : `${found} Treffer`}</p>
	<div class="shelves">
		{#each shelves as shelf (shelf.key)}
			<Shelf title={shelf.title} count={shelf.games.length}>
				{#each shelf.games as entry (entry.game.id)}
					{@const { id, locationId } = entry.game}
					<Box
						{entry}
						href="/spiele/{id}{query}"
						selected={id === selected}
						replace={selected !== null}
						players={filter.players}
						elsewhere={locationId !== null && locationId !== main?.id
							? (names.get(locationId) ?? null)
							: null}
					/>
				{/each}
			</Shelf>
		{:else}
			<p>Dazu passt kein Spiel. Ändere Personenzahl, Zeit oder Suche.</p>
		{/each}
	</div>
{/if}

{@render children()}

<Sheet bind:open={asking} title="Was spielen wir?">
	<p>Vorschläge kommen im nächsten Schritt. Bis dahin helfen dir die Filter.</p>
</Sheet>

<style>
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linejoin: round;
	}
	search {
		container-type: inline-size;
		margin-bottom: var(--s5);
	}
	.filters {
		display: grid;
		gap: var(--s3);
		align-items: end;
	}
	.shelves {
		display: grid;
		gap: var(--s5);
	}

	@media (min-width: 720px) {
		.shelves {
			grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
			align-items: start;
		}
	}

	/* Wie breit die Filter sind, hängt auch an der rechten Spalte, nicht nur am Fenster. */
	@container (min-width: 480px) {
		.filters {
			grid-template-columns: minmax(0, 1fr) fit-content(60%);
		}
		/* Suche und Personenzahl je über die ganze Zeile, sonst bräche die Personenzahl um. */
		.filters > :global(:nth-child(-n + 2)) {
			grid-column: 1 / -1;
		}
	}
	@container (min-width: 680px) {
		.filters {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		}
		.filters > :global(:nth-child(-n + 2)) {
			grid-column: auto;
		}
	}
</style>
