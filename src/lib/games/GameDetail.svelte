<!--
	Angaben, letzte Partien und Aktionen zu einem Spiel, für die rechte Spalte und das Blatt. Die
	Formulare gehen an die Aktionen der Seite /spiele/<id>.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { SubmitFunction } from '$app/forms';
	import { dayText, minutesText, peopleText, UNKNOWN } from '#lib/games/format.js';
	import Motif from '#lib/games/Motif.svelte';
	import { boxColor } from '#lib/games/motifs.js';
	import { imageUrl } from '#lib/games/picture.js';
	import { handleProblem } from '#lib/games/submit.js';
	import type { Estimable, Game, Play } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	interface Props {
		game: Game;
		rank: { rank: number; of: number; count: number } | null;
		/** Die letzten Partien, neueste zuerst. */
		plays: Play[];
		locations: { id: number; name: string }[];
		/** Filter der Liste als Anhang für Adressen, mit `?`, oder leer. */
		query: string;
		/** Den Titel zeigen; im Blatt steht er schon oben. */
		heading?: boolean;
	}

	let { game, rank, plays, locations, query, heading = false }: Props = $props();

	const color = $derived(boxColor(game));
	/** Das eigene Bild, sonst das gezeichnete Motiv am selben Platz; auch dann, wenn das Bild nicht lädt. */
	const url = $derived(imageUrl(game, 'gross'));
	let failed = $state<string | null>(null);
	const picture = $derived(url !== failed ? url : null);
	const complexity = { leicht: 'Leicht', mittel: 'Mittel', schwer: 'Schwer' };

	interface Fact {
		label: string;
		value: string;
		fields: Estimable[];
	}
	const facts = $derived<Fact[]>([
		{
			label: 'Personen',
			value: peopleText(game),
			fields: ['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers']
		},
		{
			label: 'Dauer',
			value: minutesText(game.minMinutes, game.maxMinutes),
			fields: ['minMinutes', 'maxMinutes']
		},
		{
			label: 'Komplexität',
			value: game.complexity ? complexity[game.complexity] : UNKNOWN,
			fields: ['complexity']
		},
		{ label: 'Art', value: game.tags.join(', ') || UNKNOWN, fields: ['tags'] }
	]);
	const played = $derived(
		rank
			? `${rank.count}-mal, Platz ${rank.rank} von ${rank.of}`
			: game.playedBefore === false
				? 'Noch nie'
				: game.playedBefore
					? 'Schon vor der App, noch keine Partie eingetragen'
					: 'Noch keine Partie eingetragen'
	);

	/** Nummer des Spiels, für das die Rückfrage zum Löschen offen ist. */
	let asking = $state<number | null>(null);
	let busy = $state(false);
	let root: HTMLElement;

	const action = (name: string) => `/spiele/${game.id}?/${name}${query.replace('?', '&')}`;

	/** Sendet im Hintergrund und meldet das Ergebnis; `done` erst nach Erfolg. */
	const send =
		(done: string): SubmitFunction =>
		({ cancel }) => {
			if (busy) return cancel();
			busy = true;
			return async ({ result, update }) => {
				try {
					if (result.type === 'failure') {
						showToast(result.data?.message ?? 'Das hat nicht geklappt.');
					} else if (result.type === 'error') {
						const message = handleProblem(result, 'Das hat nicht geklappt. Versuch es noch einmal.');
						if (message) showToast(message);
					} else {
						showToast(done);
						// Das Spiel ist weg: Zurück soll nicht mehr dorthin führen.
						if (result.type === 'redirect') await goto(result.location, { replace: true, refreshAll: true });
						else await update();
					}
				} finally {
					busy = false;
				}
			};
		};

	const move: SubmitFunction = (input) => {
		const target = locations.find(({ id }) => String(id) === input.formData.get('locationId'));
		if (!target || target.id === game.locationId) return input.cancel();
		return send(`„${game.title}“ steht jetzt hier: ${target.name}`)(input);
	};

	/**
	 * Der bestätigte Knopf verschwindet: weiter beim nächsten, sonst bei der ersten Aktion. Hat es nicht
	 * geklappt, steht er noch da (und war während des Sendens gesperrt): Der Fokus bleibt bei ihm.
	 */
	const confirm =
		(label: string): SubmitFunction =>
		async (input) => {
			const pressed = input.submitter;
			const finish = await send(`${label}: gilt jetzt als deine Angabe.`)(input);
			if (!finish) return;
			return async (response) => {
				await finish(response);
				await tick();
				if (document.activeElement !== document.body) return;
				(pressed?.isConnected ? pressed : root.querySelector<HTMLElement>('.confirm, a, button'))?.focus();
			};
		};

	async function keep() {
		asking = null;
		await tick();
		root.querySelector<HTMLElement>('.actions button')?.focus();
	}

	const focus = (node: HTMLElement) => node.querySelector('button')?.focus();
</script>

<div class="detail" bind:this={root}>
	<div
		class="cover"
		style:--color="var(--accent-{color})"
		style:--on-color="var(--on-accent-{color})"
	>
		<div class={['art', picture && 'photo']}>
			{#if picture}
				<img src={picture} alt="Eigenes Bild von „{game.title}“" decoding="async" onerror={() => (failed = url)} />
			{:else}
				<Motif tags={game.tags} />
			{/if}
		</div>
		{#if heading}<h2>{game.title}</h2>{/if}
	</div>

	{#if game.archivedAt}<p class="archived">Im Archiv, steht nicht mehr im Regal.</p>{/if}

	<dl>
		{#each facts as { label, value, fields } (label)}
			{@const estimated = fields.filter((field) => game.estimated.includes(field))}
			<dt>{label}</dt>
			<dd>
				<span class:unknown={value === UNKNOWN}>{value}</span>
				{#if estimated.length}
					<div class="origin">
						<small>geschätzt</small>
						<form method="POST" action={action('bestaetigen')} use:enhance={confirm(label)}>
							{#each estimated as field (field)}<input type="hidden" name="feld" value={field} />{/each}
							<button class="confirm" aria-label="Stimmt so: {label}" disabled={busy}>Stimmt so</button>
						</form>
					</div>
				{/if}
			</dd>
		{/each}
		<dt>Gespielt</dt>
		<dd>{played}</dd>
	</dl>
	{#if game.note}<p class="note">{game.note}</p>{/if}

	{#if !game.archivedAt}
		<Button variant="primary" href="/tagebuch/neu?spiel={game.id}{query.replace('?', '&')}">Partie eintragen</Button>

		<section>
			<h3>Steht hier</h3>
			<form class="chips" method="POST" action={action('umziehen')} use:enhance={move}>
				{#each locations as { id, name } (id)}
					<Toggle type="submit" label={name} name="locationId" value={id} pressed={game.locationId === id} />
				{/each}
			</form>
		</section>
	{/if}

	{#if plays.length}
		<section>
			<h3 id="partien-{game.id}">Letzte Partien</h3>
			<ul aria-labelledby="partien-{game.id}">
				{#each plays as play (play.id)}
					{@const place = play.locationName ?? ''}
					{@const people = play.players.map(({ name }) => name).join(', ')}
					<li>
						<time datetime={play.playedOn}>{dayText(play.playedOn)}</time>
						<span>{[place, people && `mit ${people}`].filter(Boolean).join(', ')}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<div class="actions">
		{#if asking === game.id}
			<p>„{game.title}“ endgültig löschen?</p>
			<div class="chips" {@attach focus}>
				<Button onclick={keep}>Abbrechen</Button>
				<form
					method="POST"
					action={action('loeschen')}
					use:enhance={send(`„${game.title}“ ist gelöscht.`)}
				>
					<Button type="submit" variant="danger" disabled={busy}>Ja, löschen</Button>
				</form>
			</div>
		{:else}
			<div class="chips">
				<Button href="/spiele/{game.id}/bearbeiten{query}">Bearbeiten</Button>
				{#if !rank}
					<Button variant="danger" onclick={() => (asking = game.id)}>Löschen</Button>
				{:else if !game.archivedAt}
					<form
						method="POST"
						action={action('archivieren')}
						use:enhance={send(`„${game.title}“ ist jetzt im Archiv.`)}
					>
						<Button type="submit" disabled={busy}>Archivieren</Button>
					</form>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.detail {
		display: grid;
		gap: var(--s4);
		overflow-wrap: anywhere;
	}
	.cover {
		display: grid;
		gap: var(--s3);
		padding: var(--s4);
		border-radius: var(--s1);
		background: var(--color);
		color: var(--on-color);
	}
	.art {
		justify-self: end;
		width: 176px;
		max-width: 100%;
		opacity: 0.6;
	}
	/* Ein eigenes Bild füllt die Breite; der Titel steht darunter auf der Farbe der Schachtel, nie auf dem Bild. */
	.photo {
		justify-self: stretch;
		width: auto;
		opacity: 1;
	}
	.photo img {
		display: block;
		width: 100%;
		max-height: 18rem;
		object-fit: cover;
		border-radius: var(--r-box);
	}
	h2 {
		font-size: 2.25rem;
		font-weight: 800;
		font-stretch: var(--narrow);
		line-height: 1;
		hyphens: auto;
	}
	h3 {
		margin-bottom: var(--s2);
		font-size: var(--text);
	}
	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--s2) var(--s4);
	}
	dt,
	small,
	.unknown,
	li span {
		color: var(--muted);
	}
	dd {
		font-weight: 600;
	}
	.origin {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--s3);
	}
	small {
		font-size: var(--text-small);
		font-weight: 400;
	}
	.unknown {
		font-weight: 400;
	}
	.confirm {
		min-height: var(--tap);
		padding: 0;
		border: 0;
		background: none;
		color: var(--action);
		font-weight: 600;
		text-decoration: underline;
	}
	.archived {
		font-weight: 600;
	}
	.note {
		white-space: pre-line;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		padding: var(--s2) 0;
		border-bottom: 1px solid var(--line);
	}
	time {
		display: block;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.actions {
		display: grid;
		gap: var(--s2);
	}
</style>
