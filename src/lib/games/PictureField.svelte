<!--
	Das eigene Bild eines Spiels im Formular: wählen oder am Handy aufnehmen, ansehen, ersetzen, entfernen.
	Das Feld hat keinen `name`: Das Bild geht nicht mit dem Formular, sondern danach als eigene Anfrage
	(picture-upload.ts). Das Formular liest die Datei beim Senden aus `input`, auch wenn sie vor der
	Bereitschaft der Seite gewählt wurde.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { IMAGE_ACCEPT } from '#lib/games/picture.js';
	import { chosenProblem } from '#lib/games/picture-upload.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';

	interface Props {
		/** Adresse des jetzigen Bildes; `null` ohne Bild oder beim Anlegen. */
		current: string | null;
		/** Das Eingabefeld, aus dem das Formular die gewählte Datei liest. */
		input: HTMLInputElement | undefined;
		/** Das jetzige Bild wird beim Speichern entfernt. */
		removing: boolean;
		/** Fehler vom Senden des Bildes; eine neue Wahl löscht ihn. */
		error: string | null;
		/** Nach dem Speichern steht ein eigenes Bild statt des Plakats. */
		shown?: boolean;
	}

	let { current, input = $bindable(), removing = $bindable(), error = $bindable(), shown = $bindable(false) }: Props = $props();

	/** Die gewählte Datei. */
	let chosen = $state<File | null>(null);
	/** Meldung zur Auswahl, etwa zu groß. */
	let problem = $state<string | null>(null);
	/** Adresse der Vorschau der gewählten Datei. */
	let preview = $state<string | null>(null);
	/** Der Browser kann die gewählte Datei nicht als Bild zeigen (etwa HEIC); der Server entscheidet beim Speichern. */
	let unviewable = $state(false);
	/** Das jetzige Bild ließ sich unter dieser Adresse nicht laden (Datei fehlt, Verbindung weg). */
	let failedCurrent = $state<string | null>(null);
	const currentFailed = $derived(current !== null && failedCurrent === current);

	// Wer vor der Bereitschaft der Seite ein Bild gewählt hat, hat es schon im Feld.
	onMount(() => read());

	function read() {
		unviewable = false;
		// Mit einer neuen Wahl ist die alte Meldung vom Server überholt.
		error = null;
		const file = input?.files?.[0] ?? null;
		problem = file ? chosenProblem(file) : null;
		if (problem && input) input.value = '';
		chosen = problem ? null : file;
		if (chosen) removing = false;
	}

	$effect(() => {
		if (!chosen) return;
		const url = URL.createObjectURL(chosen);
		preview = url;
		return () => {
			URL.revokeObjectURL(url);
			preview = null;
		};
	});

	// Ein Bild, das der Server abgelehnt hat, bleibt nicht ausgewählt: Die Meldung steht am Feld, und ein
	// anderes Bild lässt sich gleich wählen.
	$effect(() => {
		if (!error) return;
		untrack(() => {
			if (input) input.value = '';
			chosen = null;
			unviewable = false;
		});
	});

	$effect(() => {
		shown = chosen !== null || (current !== null && !removing && !currentFailed);
	});

	function discard() {
		if (input) input.value = '';
		chosen = null;
		problem = null;
		unviewable = false;
		input?.focus();
	}
</script>

<div class="picture">
	<Field
		label="Eigenes Bild (optional)"
		hint="JPEG, PNG oder WebP bis 10 MB. Am Handy kannst du auch ein Foto aufnehmen. Läuft deine Anmeldung beim Speichern ab, musst du das Bild noch einmal wählen."
		error={problem ?? error ?? undefined}
	>
		{#snippet children(control)}
			<input type="file" accept={IMAGE_ACCEPT} bind:this={input} onchange={read} {...control} />
		{/snippet}
	</Field>

	{#if chosen}
		{#if unviewable}
			<p class="hint">Dieses Bild lässt sich hier nicht als Vorschau zeigen. Beim Speichern prüft die App es.</p>
		{:else if preview}
			<img src={preview} alt="Vorschau des gewählten Bildes" onerror={() => (unviewable = true)} />
		{/if}
	{:else if current && !removing}
		{#if currentFailed}
			<p class="hint">Das gespeicherte Bild lässt sich gerade nicht laden. Du kannst ein neues wählen oder es entfernen.</p>
		{:else}
			<img src={current} alt="Das jetzige Bild" onerror={() => (failedCurrent = current)} />
		{/if}
	{/if}

	{#if chosen}
		<div class="actions">
			<Button onclick={discard}>Auswahl verwerfen</Button>
		</div>
	{:else if current && removing}
		<p role="status">Das Bild wird beim Speichern entfernt.</p>
		<div class="actions">
			<Button onclick={() => (removing = false)}>Bild behalten</Button>
		</div>
	{:else if current}
		<div class="actions">
			<Button onclick={() => (removing = true)}>Bild entfernen</Button>
		</div>
	{/if}
</div>

<style>
	.picture {
		display: grid;
		gap: var(--s3);
	}
	input {
		width: 100%;
		min-height: var(--control);
	}
	input::file-selector-button {
		min-height: var(--control);
		margin-right: var(--s3);
		padding: 0 var(--s4);
		border: 1.5px solid var(--line-button);
		border-radius: var(--r-control);
		background: var(--surface);
		color: var(--ink);
		font: inherit;
		font-weight: 650;
		cursor: pointer;
	}
	img {
		display: block;
		width: min(100%, 16rem);
		max-height: 16rem;
		object-fit: contain;
		object-position: left;
		border-radius: var(--r-image);
	}
	.hint {
		color: var(--muted);
		font-size: var(--text-small);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
