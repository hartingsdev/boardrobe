<!-- Formular zum Anlegen und Bearbeiten eines Spiels; prüft nichts selbst, das tut die Fachlogik. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { SubmitFunction } from '$app/forms';
	import {
		chooseCount,
		countAvailable,
		countChoices,
		type CountList,
		type GameFormValues
	} from '#lib/games/form.js';
	import PictureField from '#lib/games/PictureField.svelte';
	import { imageUrl, PICTURE_NOT_KEPT } from '#lib/games/picture.js';
	import { applyPicture, gameIdFromLocation } from '#lib/games/picture-upload.js';
	import { handleProblem, keepDraft, KEPT } from '#lib/games/submit.js';
	import type { Estimable } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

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
		/** Das Spiel, dessen Bild das Formular ändert; beim Anlegen fehlt es, das Bild folgt dann nach dem Anlegen. */
		picture?: { gameId: number; imageId: string | null };
	}

	let { values, locations, estimated = [], error, submitLabel, cancelHref, done, picture }: Props = $props();

	const id = $props.id();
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
			// Ein Entwurf aus einer älteren Fassung kennt vielleicht nicht alle Felder.
			current = { ...current, ...values };
			restored = true;
		}
	);

	// Das Bild geht nicht mit dem Formular, sondern danach als eigene Anfrage. Es lässt sich nicht in einem
	// Entwurf aufbewahren; der Entwurf merkt sich nur, dass es gewählt war, damit die Meldung es sagen kann.
	let fileInput = $state<HTMLInputElement>();
	let removing = $state(false);
	let pictureError = $state<string | null>(null);
	let pictureLost = $state(false);
	const pictureDraft = keepDraft(
		'spiel-bild',
		() => ({ chosen: (fileInput?.files?.length ?? 0) > 0, removing }),
		(stored) => {
			pictureLost = stored.chosen;
			removing = stored.removing;
		}
	);

	const fields = [
		'title',
		'locationId',
		'minPlayers',
		'maxPlayers',
		'bestPlayers',
		'poorPlayers',
		'minMinutes',
		'maxMinutes',
		'tags',
		'note'
	];
	const errorAt = (field: string) => (error?.field === field ? error.message : undefined);
	const general = $derived(
		problem ?? (error && !fields.includes(error.field ?? '') ? error.message : null)
	);
	const hint = (field: Estimable, text?: string) =>
		[text, estimated.includes(field) && 'Geschätzt. Wenn du es änderst, gilt deine Angabe.']
			.filter(Boolean)
			.join(' ') || undefined;

	// Die Personenzahlen: 1 bis 8 und gespeicherte darüber. Eine Zahl steht nur in einer der beiden Listen.
	const kept = untrack(() => [...values.bestPlayers, ...values.poorPlayers]);
	const counts = $derived(countChoices(kept, current.bestPlayers, current.poorPlayers));
	/** Gibt es Zahlen, die die erlaubte Spielerzahl ausschließt? */
	const limited = $derived(counts.some((count) => !countAvailable(current, 'bestPlayers', count)));
	const lists: { name: CountList; label: string }[] = [
		{ name: 'bestPlayers', label: 'Am besten mit' },
		{ name: 'poorPlayers', label: 'Eher nicht mit' }
	];
	/** Ansage für Screenreader, wenn eine Zahl in die andere Liste wechselt. */
	let announcement = $state('');
	function choose(list: CountList, count: number, on: boolean) {
		const other = list === 'bestPlayers' ? 'poorPlayers' : 'bestPlayers';
		const moved = on && current[other].includes(count);
		Object.assign(current, chooseCount(current, list, count, on));
		announcement = moved
			? `${count} steht jetzt bei „${lists.find(({ name }) => name === list)?.label}“ und nicht mehr bei „${lists.find(({ name }) => name === other)?.label}“.`
			: '';
	}

	const colors = ['Automatisch', 'Rot', 'Gelb', 'Grün', 'Blau', 'Violett', 'Türkis'];

	const submit: SubmitFunction = ({ formElement, cancel }) => {
		if (busy) return cancel();
		busy = true;
		problem = null;
		pictureError = null;
		restored = false;
		pictureLost = false;
		draft.save();
		pictureDraft.save();
		// Jetzt lesen: Wenn die Antwort kommt, ist das Formular vielleicht schon ein anderes.
		const wish = { file: fileInput?.files?.[0] ?? null, remove: removing };
		return async ({ result, update }) => {
			if (result.type === 'error') {
				busy = false;
				problem = handleProblem(
					result,
					'Das hat nicht geklappt. Deine Eingaben sind noch da, versuch es gleich noch einmal.',
					draft
				);
				return;
			}
			if (result.type === 'redirect') {
				// Die Angaben sind gespeichert. Jetzt folgt das Bild: beim Anlegen für das neue Spiel.
				const saved = picture?.gameId ?? gameIdFromLocation(result.location);
				const outcome = saved === null ? { ok: true as const } : await applyPicture(saved, wish);
				busy = false;
				draft.clear();
				pictureDraft.clear();
				if (outcome.ok) {
					showToast(done(current.title.trim()));
					// Zurück soll nicht wieder ins Formular führen.
					await goto(result.location, { replace: true, refreshAll: true });
					return;
				}
				if (outcome.expired && saved !== null) {
					location.assign(`/auth/login?next=${encodeURIComponent(`/spiele/${saved}/bearbeiten`)}`);
					return;
				}
				// Die Angaben sind gespeichert, das Bild nicht. Beim Ändern bleibt das Formular stehen, damit man
				// es noch einmal versuchen kann; ein neues Spiel gibt es jetzt schon, also geht es zu seinem Formular.
				if (picture) {
					pictureError = outcome.message;
					await tick();
					fileInput?.focus();
					return;
				}
				showToast(`${done(current.title.trim())} Das Bild hat nicht geklappt: ${outcome.message}`);
				await goto(`/spiele/${saved}/bearbeiten`, { replace: true, refreshAll: true });
				return;
			}
			busy = false;
			draft.clear();
			pictureDraft.clear();
			await update({ reset: false });
			await tick();
			formElement.querySelector<HTMLElement>('[aria-invalid=true], fieldset[data-invalid]')?.focus();
		};
	};
</script>

<form method="POST" use:enhance={submit}>
	{#if general}<p class="general" role="alert">{general}</p>{/if}
	{#if restored}<p role="status">{KEPT}{pictureLost ? ` ${PICTURE_NOT_KEPT}` : ''}</p>{/if}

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

	<fieldset class="recommended" aria-describedby="{id}-recommended">
		<legend>Empfohlene Spielerzahl <span>(optional)</span></legend>
		<p class="hint" id="{id}-recommended">
			Mit wie vielen Personen funktioniert das Spiel am besten, mit wie vielen eher nicht? Das ist etwas
			anderes als die Spielerzahl auf der Schachtel.{limited
				? ' Zahlen außerhalb der Spielerzahl sind gesperrt.'
				: ''}
		</p>
		{#each lists as { name, label } (name)}
			<fieldset
				class="counts"
				tabindex="-1"
				data-invalid={errorAt(name) ? '' : undefined}
				aria-describedby={[hint(name) && `${id}-${name}-hint`, errorAt(name) && `${id}-${name}-error`]
					.filter(Boolean)
					.join(' ') || undefined}
			>
				<legend>{label}</legend>
				{#if hint(name)}<p class="hint" id="{id}-{name}-hint">{hint(name)}</p>{/if}
				<div class="numbers">
					{#each counts as count (count)}
						<Toggle
							label={String(count)}
							{name}
							value={count}
							disabled={!countAvailable(current, name, count)}
							bind:pressed={() => current[name].includes(count), (on) => choose(name, count, on)}
						/>
					{/each}
				</div>
				{#if errorAt(name)}<p class="error" id="{id}-{name}-error">{errorAt(name)}</p>{/if}
			</fieldset>
		{/each}
		<p class="visually-hidden" aria-live="polite">{announcement}</p>
	</fieldset>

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

	<PictureField
		current={picture ? imageUrl({ id: picture.gameId, imageId: picture.imageId }, 'gross') : null}
		bind:input={fileInput}
		bind:removing
		error={pictureError}
	/>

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
	legend span {
		color: var(--muted);
		font-weight: 400;
	}
	.recommended,
	.counts {
		display: grid;
		gap: var(--s2);
	}
	.recommended {
		gap: var(--s4);
	}
	.recommended legend,
	.counts legend {
		margin-bottom: var(--s2);
	}
	.counts legend {
		font-weight: 500;
	}
	/* In den Gruppen trägt der Abstand der Gruppe, nicht der Hinweis. */
	.recommended .hint {
		margin-top: 0;
	}
	.numbers {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.error {
		color: var(--danger);
		font-size: var(--text-small);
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
