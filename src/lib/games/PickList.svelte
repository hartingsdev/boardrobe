<!-- Spiele ohne Partie zum Auswählen; der Titel öffnet das Spiel. Die Knöpfe senden die Auswahl. -->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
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
	const full = $derived(rows.every(({ id }) => selected.includes(id)));
</script>

<form method="POST" {action} use:enhance={(input) => submit(input)}>
	{#if all && rows.length}
		<div>
			<Button onclick={() => (selected = full ? [] : rows.map(({ id }) => id))}>
				{full ? 'Keine auswählen' : 'Alle auswählen'}
			</Button>
		</div>
	{/if}
	<ul>
		{#each rows as { id, title, color, playedBefore } (id)}
			<li>
				<label>
					<!-- Kein bind:group: Das kennt nur die Kästchen dieser Liste und vergäße alle anderen. -->
					<input
						type="checkbox"
						aria-label={title}
						bind:checked={() => selected.includes(id), (on) => toggle(id, on)}
					/>
				</label>
				<a href="/spiele/{id}" style:--color="var(--accent-{color})">
					<b>{title}</b>
					{#if playedBefore}<span>Schon gespielt</span>{/if}
				</a>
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
	label {
		flex: none;
		justify-content: center;
		width: var(--tap);
		margin-left: calc(-1 * var(--s3));
	}
	a {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		align-items: baseline;
		align-content: center;
		gap: 0 var(--s3);
		min-width: 0;
		min-height: var(--tap);
		padding: var(--s1) 0 var(--s1) var(--s2);
		border-left: 6px solid var(--color);
		color: inherit;
		text-decoration: none;
	}
	b {
		flex: 1;
		min-width: 0;
		font-size: var(--text-h2);
		font-stretch: var(--narrow);
		line-height: 1.15;
		overflow-wrap: anywhere;
		hyphens: auto;
	}
	span {
		color: var(--muted);
		font-size: var(--text-small);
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
