<!-- Formular zum Anlegen und Bearbeiten eines Spiels; prüft nichts selbst, das tut die Fachlogik. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { SubmitFunction } from '$app/forms';
	import {
		chooseCount,
		COLOR_NAMES,
		countAvailable,
		countChoices,
		MOTIF_CHOICES,
		posterPreview,
		type CountList,
		type GameFormValues
	} from '#lib/games/form.js';
	import PictureField from '#lib/games/PictureField.svelte';
	import { imageUrl, PICTURE_NOT_KEPT, savedWithoutPicture } from '#lib/games/picture.js';
	import { applyPicture, gameIdFromLocation } from '#lib/games/picture-upload.js';
	import Poster from '#lib/games/Poster.svelte';
	import { PALETTES } from '#lib/games/poster.js';
	import { handleProblem, keepDraft, keepNotice, KEPT } from '#lib/games/submit.js';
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
	/** Was gerade gesendet wird, solange das Bild unterwegs ist. */
	let sending = $state<'send' | 'remove' | null>(null);
	/**
	 * Die Angaben sind gespeichert, das Bild nicht, und die Seite ist inzwischen eine andere (nach dem Anlegen oder
	 * nach einer Anmeldung): Der Hinweis kommt über den Wechsel mit.
	 */
	let notice = $state<string | null>(null);
	const pictureNotice = keepNotice('spiel-bild-hinweis', (text) => (notice = text));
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
		'motif',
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

	const preview = $derived(posterPreview(current, picture?.gameId ?? 0));
	/** In der Sammlung stünde statt des Plakats ein eigenes Bild. */
	let ownPicture = $state(untrack(() => picture?.imageId != null));
	const colors = ['Automatisch', ...COLOR_NAMES];

	/** Die Adresse dieser Seite, mit der man auch nach einer Anmeldung zu ihr zurückkommt. */
	const here = () => page.url.pathname + page.url.search;

	const submit: SubmitFunction = ({ formElement, cancel }) => {
		if (busy) return cancel();
		busy = true;
		problem = null;
		pictureError = null;
		notice = null;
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
				// Die Angaben sind gespeichert, die Entwürfe damit überholt. Sofort weg, nicht erst nach dem Bild:
				// Wer die Seite währenddessen neu lädt, soll nicht angeboten bekommen, alles noch einmal zu speichern
				// (beim Anlegen entstünde ein zweites Spiel).
				draft.clear();
				pictureDraft.clear();
				const saved = picture?.gameId ?? gameIdFromLocation(result.location);
				// Beim Anlegen führt der Weg zum Formular des neuen Spiels, beim Ändern bleibt es diese Seite.
				const editUrl = picture ? here() : `/spiele/${saved}/bearbeiten`;
				const doing = wish.file ? 'send' : wish.remove ? 'remove' : null;
				sending = saved === null ? null : doing;
				const outcome = saved === null ? { ok: true as const } : await applyPicture(saved, wish);
				sending = null;
				busy = false;
				// Wer das Formular inzwischen verlassen hat, wird nicht noch einmal irgendwohin geschickt. Dass nur das
				// Bild fehlt, erfährt er trotzdem, an der Stelle, wo er jetzt ist.
				if (!formElement.isConnected) {
					if (!outcome.ok) showToast(savedWithoutPicture(outcome.message));
					return;
				}
				if (outcome.ok) {
					const message = done(current.title.trim());
					// Zurück soll nicht wieder ins Formular führen.
					await goto(result.location, { replace: true, refreshAll: true });
					// Erst dort: Die neue Seite liegt als Dialog über allem und muss die Meldung selbst vorlesen.
					showToast(message);
					return;
				}
				// Die Angaben sind gespeichert, das Bild nicht: Das muss die Person immer erfahren.
				const text = savedWithoutPicture(outcome.message);
				// Der Hinweis überlebt die Anmeldung und erscheint auf dem Formular, zu dem sie zurückführt. Verbietet der
				// Browser die Ablage, kann er nichts mitnehmen: Dann geht es unten weiter, ohne zur Anmeldung zu springen.
				if (outcome.expired && saved !== null && pictureNotice.leave(editUrl, text)) {
					location.assign(`/auth/login?next=${encodeURIComponent(editUrl)}`);
					return;
				}
				if (picture) {
					// Beim Ändern bleibt das Formular stehen, damit man es noch einmal versuchen kann.
					pictureError = text;
					await tick();
					fileInput?.focus();
					return;
				}
				// Ein neues Spiel gibt es jetzt schon; ein zweiter Versuch hier würde ein Duplikat anlegen. Es geht
				// zu seinem Formular, und der Hinweis kommt mit. Kann der Browser ihn nicht ablegen, trägt ihn eine
				// Meldung über den Wechsel.
				if (!pictureNotice.leave(editUrl, text)) showToast(text);
				await goto(editUrl, { replace: true, refreshAll: true });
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
	{#if notice}<p role="status">{notice}</p>{/if}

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
			'Mit Komma trennen. Bleibt das Motiv auf „Automatisch“, richtet es sich nach der Art, etwa Legespiel, Kartenspiel oder Würfelspiel.'
		)}
		error={errorAt('tags')}
	>
		{#snippet children(control)}
			<input name="tags" autocomplete="off" bind:value={current.tags} {...control} />
		{/snippet}
	</Field>

	<!-- Schmal neben dem Motiv, ab 720 px neben dem ganzen Formular. Die Größe steht fest, nichts verrutscht. -->
	<div class="preview" aria-hidden="true" data-testid="vorschau"><div><Poster game={preview} /></div></div>

	<div class="motif">
		<Field
			label="Motiv"
			hint={ownPicture ? 'In der Sammlung steht dein eigenes Bild. Das Plakat gibt die Farben vor.' : undefined}
			error={errorAt('motif')}
		>
			{#snippet children(control)}
				<select name="motif" bind:value={current.motif} {...control}>
					<option value="">Automatisch nach der Art</option>
					{#each MOTIF_CHOICES as { value, label } (value)}<option {value}>{label}</option>{/each}
				</select>
			{/snippet}
		</Field>
	</div>

	<fieldset aria-describedby="{id}-color">
		<legend>Farbe des Plakats</legend>
		<p class="hint" id="{id}-color">
			„Automatisch“ nimmt die Farbe des Motivs.{picture ? '' : ' Ist keines gewählt, steht die Farbe erst nach dem Anlegen fest.'}
		</p>
		<div class="colors">
			{#each colors as name, n (n)}
				<label>
					<input
						type="radio"
						name="color"
						value={n ? String(n) : ''}
						bind:group={current.color}
						style:--color={n ? PALETTES[n - 1].sky : 'transparent'}
					/>
					<span>{name}</span>
				</label>
			{/each}
		</div>
	</fieldset>

	<PictureField
		current={picture ? imageUrl({ id: picture.gameId, imageId: picture.imageId }, 'gross') : null}
		bind:input={fileInput}
		bind:removing
		bind:error={pictureError}
		bind:shown={ownPicture}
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

	<div class="buttons">
		<Button type="submit" variant="primary" disabled={busy}>{submitLabel}</Button>
		<Button href={cancelHref}>Abbrechen</Button>
	</div>
	<p class="sending" role="status">{sending === 'send' ? 'Bild wird gesendet …' : sending === 'remove' ? 'Bild wird entfernt …' : ''}</p>
</form>

<style>
	form {
		position: relative;
		display: grid;
		grid-template-columns: 120px minmax(0, 1fr);
		gap: 22px var(--s4);
		max-width: 36rem;
	}
	form > :global(*) {
		grid-column: 1 / -1;
	}
	form > .preview {
		grid-column: 1;
	}
	form > .motif {
		grid-column: 2;
		min-width: 0;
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
		font-weight: 650;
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
		font-weight: 600;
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
		grid-template-columns: repeat(auto-fill, minmax(8.25rem, 1fr));
		margin-top: var(--s1);
	}
	/* Der Auswahlknopf ist das Farbfeld selbst; gewählt trägt es einen Ring. */
	.colors input {
		width: 28px;
		height: 28px;
		margin: var(--s1);
		border: 1.5px solid var(--line-control);
		border-radius: 50%;
		appearance: none;
		background: var(--color);
		cursor: pointer;
	}
	.colors input:checked {
		box-shadow:
			0 0 0 2px var(--bg),
			0 0 0 5px var(--ink);
	}
	.colors input:focus-visible {
		outline-offset: 7px;
	}
	.colors :checked + span {
		font-weight: 650;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.sending {
		min-height: 1.45em;
		color: var(--muted);
	}

	@media (min-width: 720px) {
		form {
			grid-template-columns: minmax(0, 1fr);
			max-width: 56rem;
			padding-right: calc(220px + 48px);
		}
		form > .motif {
			grid-column: 1;
		}
		form > .preview {
			position: absolute;
			inset: 0 0 0 auto;
			width: 220px;
		}
		.preview > div {
			position: sticky;
			top: calc(var(--nav-height) + var(--s5));
		}
	}
	@media (forced-colors: active) {
		.colors input {
			appearance: auto;
		}
	}
</style>
