<!-- Spiele ohne Partie zum Auswählen; der Titel öffnet das Spiel. Die Knöpfe senden die Auswahl. -->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import GameRow from '#lib/games/GameRow.svelte';
	import type { OpenRow } from '#lib/games/statistics-rows.js';
	import Button from '#lib/ui/Button.svelte';

	interface Props {
		rows: OpenRow[];
		/** Nummern der ausgewählten Spiele, auch solcher, die diese Liste nicht zeigt. */
		selected: number[];
		action: string;
		submit: SubmitFunction;
		busy: boolean;
		/** Einen Knopf zeigen, der alle auswählt. */
		all?: boolean;
	}

	let { rows, selected = $bindable(), action, submit, busy, all = false }: Props = $props();

	const toggle = (id: number, on: boolean) =>
		(selected = on ? [...selected, id] : selected.filter((other) => other !== id));
	const full = $derived(rows.every(({ game }) => selected.includes(game.id)));
</script>

<form method="POST" {action} use:enhance={(input) => submit(input)}>
	{#if all && rows.length}
		<div>
			<Button onclick={() => (selected = full ? [] : rows.map(({ game }) => game.id))}>
				{full ? 'Keine auswählen' : 'Alle auswählen'}
			</Button>
		</div>
	{/if}
	<ul>
		{#each rows as { game, playedBefore } (game.id)}
			<li>
				<label>
					<!-- Kein bind:group: Das kennt nur die Kästchen dieser Liste und vergäße alle anderen. -->
					<input
						type="checkbox"
						aria-label={game.title}
						bind:checked={() => selected.includes(game.id), (on) => toggle(game.id, on)}
					/>
				</label>
				<GameRow {game} href="/spiele/{game.id}">
					{#if playedBefore}<span>Schon gespielt</span>{/if}
				</GameRow>
			</li>
		{:else}
			<li>Alles einsortiert.</li>
		{/each}
	</ul>
	{#each selected as id (id)}<input type="hidden" name="spiel" value={id} />{/each}
	<!-- Der Bereich für die Ansage steht von Anfang an da: Einer, der erst mit seinem Text entsteht, bleibt oft stumm. -->
	<div class="count" class:idle={selected.length === 0}>
		<p aria-live="polite">{#if selected.length}{selected.length === 1 ? '1 Spiel' : `${selected.length} Spiele`} ausgewählt{/if}</p>
		{#if selected.length}<Button onclick={() => (selected = [])}>Auswahl aufheben</Button>{/if}
	</div>
	{#if rows.length}
		<div class="buttons">
			<Button type="submit" name="gespielt" value="ja" disabled={busy}>Schon gespielt</Button>
			<Button type="submit" name="gespielt" value="nein" disabled={busy}>Noch nie gespielt</Button>
		</div>
	{/if}
</form>

<style>
	form {
		display: grid;
		gap: var(--s3);
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		min-height: var(--control);
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	/* Über die ganze Höhe der Zeile zu treffen. */
	label {
		flex: none;
		align-self: stretch;
		justify-content: center;
		width: var(--tap);
		margin: 0 var(--s1) 0 calc(-1 * var(--s3));
	}
	.count {
		align-items: center;
		font-weight: 600;
	}
	/* Ohne Auswahl ist der Bereich leer: Er bleibt für Vorleseprogramme da, nimmt aber keinen Platz im Raster
	   (und keine Lücke davor und danach). */
	.idle {
		position: absolute;
	}
	.count,
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
