<!-- Formular zum Anlegen und Bearbeiten eines Spiels; prüft nichts selbst, das tut die Fachlogik. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { SubmitFunction } from '$app/forms';
	import type { GameFormValues } from '#lib/games/form.js';
	import { handleProblem, keepDraft, KEPT } from '#lib/games/submit.js';
	import type { Estimable } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';

	interface Props {
		/** Anfangswerte; danach gilt, was im Formular steht. */
		values: GameFormValues;
		/** Leer bei archivierten Spielen: Sie stehen nirgends. */
		locations: { id: number; name: string }[];
		estimated?: Estimable[];
		error: { message: string; field: string | null } | null;
		submitLabel: string;
		cancelHref: string;
		/** Meldung nach dem Speichern. */
		done: (title: string) => string;
	}

	let { values, locations, estimated = [], error, submitLabel, cancelHref, done }: Props = $props();

	let current = $state(untrack(() => ({ ...values })));
	let busy = $state(false);
	/** Meldung, wenn das Senden selbst gescheitert ist. */
	let problem = $state<string | null>(null);
	/** Die Eingaben stammen aus einem Entwurf. */
	let restored = $state(false);
	const draft = keepDraft(
		'spiel',
		() => $state.snapshot(current),
		(values) => {
			current = values;
			restored = true;
		}
	);

	const fields = ['title', 'locationId', 'minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes', 'tags', 'note'];
	const errorAt = (field: string) => (error?.field === field ? error.message : undefined);
	const general = $derived(
		problem ?? (error && !fields.includes(error.field ?? '') ? error.message : null)
	);
	const hint = (field: Estimable, text?: string) =>
		[text, estimated.includes(field) && 'Geschätzt. Wenn du es änderst, gilt deine Angabe.']
			.filter(Boolean)
			.join(' ') || undefined;

	const colors = ['Automatisch', 'Rot', 'Gelb', 'Grün', 'Blau', 'Violett', 'Türkis'];

	const submit: SubmitFunction = ({ formElement, cancel }) => {
		if (busy) return cancel();
		busy = true;
		problem = null;
		restored = false;
		draft.save();
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'error') {
				problem = handleProblem(
					result,
					'Das hat nicht geklappt. Deine Eingaben sind noch da, versuch es gleich noch einmal.',
					draft
				);
				return;
			}
			draft.clear();
			if (result.type === 'redirect') {
				showToast(done(current.title.trim()));
				// Zurück soll nicht wieder ins Formular führen.
				await goto(result.location, { replace: true, refreshAll: true });
				return;
			}
			await update({ reset: false });
			await tick();
			formElement.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
		};
	};
</script>

<form method="POST" use:enhance={submit}>
	{#if general}<p class="general" role="alert">{general}</p>{/if}
	{#if restored}<p role="status">{KEPT}</p>{/if}

	<Field label="Titel" error={errorAt('title')}>
		{#snippet children(control)}
			<input name="title" autocomplete="off" bind:value={current.title} {...control} />
		{/snippet}
	</Field>

	{#if locations.length}
		<Field label="Standort" error={errorAt('locationId')}>
			{#snippet children(control)}
				<select name="locationId" bind:value={current.locationId} {...control}>
					{#each locations as { id, name } (id)}<option value={String(id)}>{name}</option>{/each}
				</select>
			{/snippet}
		</Field>
	{/if}

	<div class="pair">
		<Field label="Personen mindestens" hint={hint('minPlayers')} error={errorAt('minPlayers')}>
			{#snippet children(control)}
				<input name="minPlayers" inputmode="numeric" autocomplete="off" bind:value={current.minPlayers} {...control} />
			{/snippet}
		</Field>
		<Field label="Personen höchstens" hint={hint('maxPlayers')} error={errorAt('maxPlayers')}>
			{#snippet children(control)}
				<input name="maxPlayers" inputmode="numeric" autocomplete="off" bind:value={current.maxPlayers} {...control} />
			{/snippet}
		</Field>
	</div>

	<div class="pair">
		<Field label="Minuten mindestens" hint={hint('minMinutes')} error={errorAt('minMinutes')}>
			{#snippet children(control)}
				<input name="minMinutes" inputmode="numeric" autocomplete="off" bind:value={current.minMinutes} {...control} />
			{/snippet}
		</Field>
		<Field label="Minuten höchstens" hint={hint('maxMinutes')} error={errorAt('maxMinutes')}>
			{#snippet children(control)}
				<input name="maxMinutes" inputmode="numeric" autocomplete="off" bind:value={current.maxMinutes} {...control} />
			{/snippet}
		</Field>
	</div>

	<div>
		<Segmented
			label="Komplexität"
			name="complexity"
			options={[
				{ value: '', label: 'Weiß nicht' },
				{ value: 'leicht', label: 'Leicht' },
				{ value: 'mittel', label: 'Mittel' },
				{ value: 'schwer', label: 'Schwer' }
			]}
			bind:value={current.complexity}
		/>
		{#if hint('complexity')}<p class="hint">{hint('complexity')}</p>{/if}
	</div>

	<Field
		label="Art"
		hint={hint(
			'tags',
			'Mit Komma trennen. Legespiel, Kartenspiel, Würfelspiel und andere bestimmen das Bild auf der Schachtel.'
		)}
		error={errorAt('tags')}
	>
		{#snippet children(control)}
			<input name="tags" autocomplete="off" bind:value={current.tags} {...control} />
		{/snippet}
	</Field>

	<Field label="Notiz" error={errorAt('note')}>
		{#snippet children(control)}
			<textarea name="note" rows="3" bind:value={current.note} {...control}></textarea>
		{/snippet}
	</Field>

	<Segmented
		label="Schon vor der App gespielt?"
		name="playedBefore"
		options={[
			{ value: '', label: 'Weiß nicht' },
			{ value: 'ja', label: 'Ja' },
			{ value: 'nein', label: 'Nein' }
		]}
		bind:value={current.playedBefore}
	/>

	<fieldset>
		<legend>Farbe der Schachtel</legend>
		<div class="colors">
			{#each colors as name, n (n)}
				<label>
					<input type="radio" name="color" value={n ? String(n) : ''} bind:group={current.color} />
					{#if n}<span class="swatch" style:--color="var(--accent-{n})"></span>{/if}
					<span>{name}</span>
				</label>
			{/each}
		</div>
	</fieldset>

	<div class="buttons">
		<Button type="submit" variant="primary" disabled={busy}>{submitLabel}</Button>
		<Button href={cancelHref}>Abbrechen</Button>
	</div>
</form>

<style>
	form {
		display: grid;
		gap: var(--s4);
		max-width: 36rem;
	}
	.general {
		color: var(--danger);
		font-weight: 600;
	}
	.pair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s3);
		/* Verschieden lange Hinweise: Die Felder stehen trotzdem auf einer Höhe. */
		align-items: end;
	}
	.hint {
		margin-top: var(--s2);
		color: var(--muted);
		font-size: var(--text-small);
	}
	fieldset {
		min-width: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		font-weight: 600;
	}
	.colors {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
		gap: 0 var(--s3);
	}
	.swatch {
		width: var(--s5);
		height: var(--s5);
		border-radius: var(--r-box);
		background: var(--color);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
