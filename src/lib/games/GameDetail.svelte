<!--
	Ein Spiel als ganze Seite: das Plakat oben, ab 720 px links, dazu Angaben, letzte Partien und Aktionen. Die
	Formulare gehen an die Aktionen der Seite /spiele/<id>. Die Farben des Plakats setzt, wer es einbindet
	(`posterStyle`).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { SubmitFunction } from '$app/forms';
	import { dayText, minutesText, peopleText, UNKNOWN } from '#lib/games/format.js';
	import Poster from '#lib/games/Poster.svelte';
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
		/** Kennung der Überschrift. */
		titleId: string;
	}

	let { game, rank, plays, locations, query, titleId }: Props = $props();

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
						// Das Spiel ist weg: Zurück soll nicht mehr dorthin führen.
						if (result.type === 'redirect') {
							await goto(result.location, { replace: true, refreshAll: true, reset: false });
						} else await update();
						// Danach, damit die Seite sie vorliest, die jetzt zu sehen ist.
						showToast(done);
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
				// Ohne Fokus ist es die Seite oder der Dialog um alles herum.
				if (!document.activeElement?.contains(root)) return;
				const next = pressed?.isConnected ? pressed : root.querySelector<HTMLElement>('.confirm');
				(next ?? root.querySelector<HTMLElement>('a, button'))?.focus();
			};
		};

	async function keep() {
		asking = null;
		await tick();
		root.querySelector<HTMLElement>('.actions button')?.focus();
	}

	const focus = (node: HTMLElement) => node.querySelector('button')?.focus();
</script>

<article>
	<div class="picture"><Poster {game} size="gross" alt="Eigenes Bild von „{game.title}“" fill /></div>
	<div class="text" bind:this={root}>
		<h2 id={titleId} class:long={/\p{L}{14}/u.test(game.title)}>{game.title}</h2>

		{#if game.archivedAt}
			<p class="archived">Im Archiv, steht nicht mehr im Regal.</p>
		{:else}
			<div class="main">
				<Button variant="primary" href="/tagebuch/neu?spiel={game.id}{query.replace('?', '&')}">Partie eintragen</Button>
			</div>
		{/if}

		<dl>
			{#each facts as { label, value, fields } (label)}
				{@const estimated = fields.filter((field) => game.estimated.includes(field))}
				<div>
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
				</div>
			{/each}
			<div>
				<dt>Gespielt</dt>
				<dd>{played}</dd>
			</div>
		</dl>
		{#if game.note}<p class="note">{game.note}</p>{/if}

		{#if !game.archivedAt}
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
</article>

<style>
	.picture {
		height: min(112vw, 62dvh);
	}
	.text {
		display: grid;
		gap: var(--s5);
		align-content: start;
		min-width: 0;
		max-width: 620px;
		padding: 22px 20px calc(36px + env(safe-area-inset-bottom));
		overflow-wrap: anywhere;
	}
	h2 {
		margin-bottom: calc(-1 * var(--s1));
		font-size: clamp(1.875rem, 11vw - 6px, 2.875rem);
		line-height: 1.02;
	}
	/* Nur Wörter, die sonst nicht in eine Zeile passen; gewöhnliche rutschen ganz in die nächste. */
	.long {
		hyphens: auto;
		hyphenate-limit-chars: 14 4 4;
	}
	.main {
		display: grid;
	}
	.main > :global(.button) {
		min-height: 52px;
	}
	h3 {
		margin-bottom: var(--s2);
	}
	dl > div {
		display: grid;
		grid-template-columns: 108px minmax(0, 1fr);
		gap: var(--s3);
		padding: 9px 0;
		border-bottom: 1px solid var(--line);
	}
	dt,
	small,
	.unknown,
	li span {
		color: var(--muted);
	}
	dd {
		font-weight: 650;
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
		font-weight: 500;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.archived {
		font-weight: 650;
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
		padding: 3px 0;
	}
	time {
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.actions {
		display: grid;
		gap: var(--s2);
	}

	@media (min-width: 720px) {
		article {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.picture {
			position: sticky;
			top: 0;
			height: 100dvh;
		}
		.text {
			padding: 72px 36px 48px;
		}
		h2 {
			font-size: clamp(2.125rem, 4.5vw, 3.75rem);
		}
	}
	@media (min-width: 1100px) {
		.text {
			max-width: 680px;
			padding: 80px 64px 48px;
		}
		.main {
			justify-items: start;
		}
		.main > :global(.button) {
			padding-inline: 36px;
		}
	}
</style>
