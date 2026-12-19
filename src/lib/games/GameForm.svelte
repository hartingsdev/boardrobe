<!-- Form for adding and editing a game; checks nothing itself, the domain logic does that. -->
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
		/** Initial values; after that, whatever is in the form counts. */
		values: GameFormValues;
		/** Empty for archived games: they are not kept anywhere. */
		locations: { id: number; name: string }[];
		estimated?: Estimable[];
		error: { message: string; field: string | null } | null;
		submitLabel: string;
		cancelHref: string;
		/** Message after saving. */
		done: (title: string) => string;
		/** The game whose picture the form changes; missing when adding, the picture then follows after the game is created. */
		picture?: { gameId: number; imageId: string | null };
	}

	let { values, locations, estimated = [], error, submitLabel, cancelHref, done, picture }: Props = $props();

	const id = $props.id();
	let current = $state(untrack(() => ({ ...values })));
	let busy = $state(false);
	/** Message when the sending itself failed. */
	let problem = $state<string | null>(null);
	/** The inputs come from a draft. */
	let restored = $state(false);
	const draft = keepDraft(
		'game',
		() => $state.snapshot(current),
		(values) => {
			// A draft from an older version may not know all fields.
			current = { ...current, ...values };
			restored = true;
		}
	);

	// The picture does not go with the form but afterwards as a request of its own. It cannot be kept in a
	// draft; the draft only remembers that one was chosen, so that the message can say so.
	let fileInput = $state<HTMLInputElement>();
	let removing = $state(false);
	let pictureError = $state<string | null>(null);
	let pictureLost = $state(false);
	/** What is being sent while the picture is on its way. */
	let sending = $state<'send' | 'remove' | null>(null);
	/**
	 * The details are saved, the picture is not, and the page has become a different one (after adding or
	 * after signing in): the notice comes along across the change.
	 */
	let notice = $state<string | null>(null);
	const pictureNotice = keepNotice('game-picture-notice', (text) => (notice = text));
	const pictureDraft = keepDraft(
		'game-picture',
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
		[text, estimated.includes(field) && 'Estimated. If you change it, your value counts.']
			.filter(Boolean)
			.join(' ') || undefined;

	// The player counts: 1 to 8 and saved ones above. A number is in only one of the two lists.
	const kept = untrack(() => [...values.bestPlayers, ...values.poorPlayers]);
	const counts = $derived(countChoices(kept, current.bestPlayers, current.poorPlayers));
	/** Are there numbers that the allowed player count rules out? */
	const limited = $derived(counts.some((count) => !countAvailable(current, 'bestPlayers', count)));
	const lists: { name: CountList; label: string }[] = [
		{ name: 'bestPlayers', label: 'Best with' },
		{ name: 'poorPlayers', label: 'Not great with' }
	];
	/** Announcement for screen readers when a number moves to the other list. */
	let announcement = $state('');
	function choose(list: CountList, count: number, on: boolean) {
		const other = list === 'bestPlayers' ? 'poorPlayers' : 'bestPlayers';
		const moved = on && current[other].includes(count);
		Object.assign(current, chooseCount(current, list, count, on));
		announcement = moved
			? `${count} is now under “${lists.find(({ name }) => name === list)?.label}” and no longer under “${lists.find(({ name }) => name === other)?.label}”.`
			: '';
	}

	const preview = $derived(posterPreview(current, picture?.gameId ?? 0));
	const colors = ['Automatic', ...COLOR_NAMES];

	/** The address of this page, which also leads back to it after signing in. */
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
		// Read now: by the time the answer arrives, the form may already be a different one.
		const wish = { file: fileInput?.files?.[0] ?? null, remove: removing };
		return async ({ result, update }) => {
			if (result.type === 'error') {
				busy = false;
				problem = handleProblem(
					result,
					'That didn’t work. Your entries are still here. Try again in a moment.',
					draft
				);
				return;
			}
			if (result.type === 'redirect') {
				// The details are saved, so the drafts are outdated. Drop them right away, not only after the picture:
				// whoever reloads the page in the meantime should not be offered to save everything again (when adding,
				// that would create a second game).
				draft.clear();
				pictureDraft.clear();
				const saved = picture?.gameId ?? gameIdFromLocation(result.location);
				// When adding, the way leads to the form of the new game; when editing it stays this page.
				const editUrl = picture ? here() : `/games/${saved}/edit`;
				const doing = wish.file ? 'send' : wish.remove ? 'remove' : null;
				sending = saved === null ? null : doing;
				const outcome = saved === null ? { ok: true as const } : await applyPicture(saved, wish);
				sending = null;
				busy = false;
				// Whoever has left the form in the meantime is not sent anywhere again. They still learn that only the
				// picture is missing, at the place where they are now.
				if (!formElement.isConnected) {
					if (!outcome.ok) showToast(savedWithoutPicture(outcome.message));
					return;
				}
				if (outcome.ok) {
					const message = done(current.title.trim());
					// Back should not lead into the form again.
					await goto(result.location, { replace: true, refreshAll: true });
					// Only there: the new page lies over everything as a dialog and has to read out the message itself.
					showToast(message);
					return;
				}
				// The details are saved, the picture is not: the person must always learn about that.
				const text = savedWithoutPicture(outcome.message);
				// The notice survives signing in and appears on the form it leads back to. If the browser forbids the
				// storage, it cannot carry anything along: then things go on below, without jumping to the sign-in.
				if (outcome.expired && saved !== null && pictureNotice.leave(editUrl, text)) {
					location.assign(`/auth/login?next=${encodeURIComponent(editUrl)}`);
					return;
				}
				if (picture) {
					// When editing, the form stays so that you can try again.
					pictureError = text;
					await tick();
					fileInput?.focus();
					return;
				}
				// A new game already exists now; a second attempt here would create a duplicate. The way leads to its
				// form, and the notice comes along. If the browser cannot store it, a toast carries it across the
				// change.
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

	<Field label="Title" error={errorAt('title')}>
		{#snippet children(control)}
			<input name="title" autocomplete="off" bind:value={current.title} {...control} />
		{/snippet}
	</Field>

	{#if locations.length}
		<Field label="Location" error={errorAt('locationId')}>
			{#snippet children(control)}
				<select name="locationId" bind:value={current.locationId} {...control}>
					{#each locations as { id, name } (id)}<option value={String(id)}>{name}</option>{/each}
				</select>
			{/snippet}
		</Field>
	{/if}

	<div class="pair">
		<Field label="Minimum players" hint={hint('minPlayers')} error={errorAt('minPlayers')}>
			{#snippet children(control)}
				<input name="minPlayers" inputmode="numeric" autocomplete="off" bind:value={current.minPlayers} {...control} />
			{/snippet}
		</Field>
		<Field label="Maximum players" hint={hint('maxPlayers')} error={errorAt('maxPlayers')}>
			{#snippet children(control)}
				<input name="maxPlayers" inputmode="numeric" autocomplete="off" bind:value={current.maxPlayers} {...control} />
			{/snippet}
		</Field>
	</div>

	<fieldset class="recommended" aria-describedby="{id}-recommended">
		<legend>Recommended player count <span>(optional)</span></legend>
		<p class="hint" id="{id}-recommended">
			How many players does the game work best with, and how many is it not great with? This is not the same
			as the player count on the box.{limited
				? ' Numbers outside the player count are locked.'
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
		<Field label="Minimum minutes" hint={hint('minMinutes')} error={errorAt('minMinutes')}>
			{#snippet children(control)}
				<input name="minMinutes" inputmode="numeric" autocomplete="off" bind:value={current.minMinutes} {...control} />
			{/snippet}
		</Field>
		<Field label="Maximum minutes" hint={hint('maxMinutes')} error={errorAt('maxMinutes')}>
			{#snippet children(control)}
				<input name="maxMinutes" inputmode="numeric" autocomplete="off" bind:value={current.maxMinutes} {...control} />
			{/snippet}
		</Field>
	</div>

	<div>
		<Segmented
			label="Complexity"
			name="complexity"
			options={[
				{ value: '', label: 'Not sure' },
				{ value: 'light', label: 'Light' },
				{ value: 'medium', label: 'Medium' },
				{ value: 'heavy', label: 'Heavy' }
			]}
			bind:value={current.complexity}
		/>
		{#if hint('complexity')}<p class="hint">{hint('complexity')}</p>{/if}
	</div>

	<Field
		label="Tags"
		hint={hint(
			'tags',
			'Separate with commas. If the motif stays on “Automatic”, it follows the tags, for example tile-laying, card game or dice game.'
		)}
		error={errorAt('tags')}
	>
		{#snippet children(control)}
			<input name="tags" autocomplete="off" bind:value={current.tags} {...control} />
		{/snippet}
	</Field>

	<!-- Narrow beside the motif, from 720 px beside the whole form. The size is fixed, nothing shifts. -->
	<div class="preview" aria-hidden="true" data-testid="preview"><div><Poster game={preview} /></div></div>

	<div class="motif">
		<Field label="Motif" error={errorAt('motif')}>
			{#snippet children(control)}
				<select name="motif" bind:value={current.motif} {...control}>
					<option value="">Automatic</option>
					{#each MOTIF_CHOICES as { value, label } (value)}<option {value}>{label}</option>{/each}
				</select>
			{/snippet}
		</Field>
	</div>

	<fieldset aria-describedby="{id}-color">
		<legend>Poster colour</legend>
		<p class="hint" id="{id}-color">
			“Automatic” uses the colour of the motif.{picture ? '' : ' If no motif is chosen, the colour is only settled once the game has been added.'}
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
		current={picture ? imageUrl({ id: picture.gameId, imageId: picture.imageId }, 'large') : null}
		bind:input={fileInput}
		bind:removing
		bind:error={pictureError}
	/>

	<Field label="Note" error={errorAt('note')}>
		{#snippet children(control)}
			<textarea name="note" rows="3" bind:value={current.note} {...control}></textarea>
		{/snippet}
	</Field>

	<Segmented
		label="Played before the app?"
		name="playedBefore"
		options={[
			{ value: '', label: 'Not sure' },
			{ value: 'yes', label: 'Yes' },
			{ value: 'no', label: 'No' }
		]}
		bind:value={current.playedBefore}
	/>

	<div class="buttons">
		<Button type="submit" variant="primary" disabled={busy}>{submitLabel}</Button>
		<Button href={cancelHref}>Cancel</Button>
	</div>
	<p class="sending" role="status">{sending === 'send' ? 'Sending picture …' : sending === 'remove' ? 'Removing picture …' : ''}</p>
</form>

<style>
	form {
		position: relative;
		display: grid;
		grid-template-columns: 120px minmax(0, 1fr);
		gap: var(--s-field) var(--s4);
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
		/* Hints of different lengths: the fields still line up. */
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
	/* In the groups the spacing of the group applies, not that of the hint. */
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
		grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
		gap: 0 var(--s3);
		margin-top: var(--s1);
	}
	/* The radio button is the colour field itself; when chosen it has a ring. */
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
			padding-right: calc(220px + var(--s6));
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
