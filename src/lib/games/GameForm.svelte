<!-- Form for adding and editing a game; checks nothing itself, the domain logic does that. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import type { SubmitFunction } from '$app/forms';
	import {
		afterLostAnswer,
		chooseCount,
		countAvailable,
		countChoices,
		MOTIF_CHOICES,
		posterPreview,
		type CountList,
		type GameFormValues,
		mergedValues,
		weightComplexity
	} from '#lib/games/form.js';
	import { COLOR_NAMES } from '#lib/shared/poster-source.js';
	import { COMPLEXITY_LABELS, FEEL_LABELS, MODE_LABELS } from '#lib/games/format.js';
	import { dayText } from '#lib/shared/dates.js';
	import PictureField from '#lib/games/PictureField.svelte';
	import { imageUrl, PICTURE_NOT_KEPT, savedWithoutPicture } from '#lib/shared/picture.js';
	import { applyPicture, gameIdFromLocation } from '#lib/games/picture-upload.js';
	import Poster from '#lib/games/Poster.svelte';
	import { PALETTES } from '#lib/games/poster.js';
	import { handleProblem, keepDraft, keepNotice, KEPT } from '#lib/games/submit.js';
	import { FEELS, isVisible, MODES, type Estimable } from '#lib/shared/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { adopt } from '#lib/ui/suggestions.js';
	import { showToast } from '#lib/ui/Toast.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import TokenField from '#lib/ui/TokenField.svelte';

	interface Props {
		/** Initial values; after that, whatever is in the form counts. */
		values: GameFormValues;
		/**
		 * The values of the stored game when the form was opened, as JSON. They go along, so that saving does not undo
		 * what others have changed in the meantime.
		 */
		before?: string;
		/** Empty for archived games: they are not kept anywhere. */
		locations: { id: number; name: string }[];
		/** The names of the categories the account has. */
		categories: string[];
		/** The same for the tags. */
		tags: string[];
		/** Who can be chosen as someone who explains the rules. */
		players: { id: number; name: string }[];
		/** The day the saved BoardGameGeek rating was looked up. */
		ratedOn?: string | null;
		estimated?: Estimable[];
		error: { message: string; field: string | null } | null;
		submitLabel: string;
		cancelHref: string;
		/** Message after saving. */
		done: (title: string) => string;
		/** The game whose picture the form changes; missing when adding, the picture then follows after the game is created. */
		picture?: { gameId: number; imageId: string | null };
	}

	let {
		values,
		before,
		locations,
		categories,
		tags,
		players,
		ratedOn = null,
		estimated = [],
		error,
		submitLabel,
		cancelHref,
		done,
		picture
	}: Props = $props();

	const id = $props.id();
	let current = $state(untrack(() => ({ ...values })));
	// Belongs to the inputs: it stays as long as they do, even if the page loads its data again.
	let basis = $state(untrack(() => before));
	/** What was sent when no answer came: it may be saved or not. */
	let unanswered: GameFormValues | null = null;
	/** A category still in the field, not taken yet. */
	let pendingCategory = $state('');
	let pendingTag = $state('');
	/** The same for a player who can explain the rules. */
	let pendingExplainer = $state('');
	let busy = $state(false);
	/** Message when the sending itself failed. */
	let problem = $state<string | null>(null);
	/** The inputs come from a draft. */
	let restored = $state(false);
	/** Everything in the form. What is still in a field for several entries counts as one of them. */
	const entered = (): GameFormValues => ({
		...$state.snapshot(current),
		categories: adopt(categories, current.categories, [pendingCategory]),
		tags: adopt(tags, current.tags, [pendingTag]),
		explainers: adopt(
			players.map(({ name }) => name),
			current.explainers,
			[pendingExplainer]
		)
	});
	const draft = keepDraft(
		'game',
		// After a reload, what was still in the field is a chip like the others.
		() => ({ ...entered(), before: basis }),
		({ before, ...values }) => {
			// A draft from an older version may not know all fields.
			current = { ...current, ...values };
			basis = before;
			// It was stored just before sending, and the answer never arrived here.
			unanswered = $state.snapshot(current);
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
		'locationIds',
		'minPlayers',
		'maxPlayers',
		'bestPlayers',
		'poorPlayers',
		'minMinutes',
		'maxMinutes',
		'weight',
		'categories',
		'tags',
		'note'
	];
	/** The further details are folded away, so that the form stays short on a phone. */
	const groups = {
		style: ['mode', 'feel'],
		start: ['setupMinutes', 'explainMinutes', 'explainers'],
		about: ['description', 'edition', 'year', 'minAge', 'bggRating', 'bggUrl', 'rulesUrl'],
		picture: ['motif', 'color']
	} satisfies Record<string, (keyof GameFormValues)[]>;
	type Group = keyof typeof groups;
	const holds = (group: Group, field: string | null | undefined) =>
		// The domain calls the names of the players differently from the form.
		(groups[group] as string[]).includes(field === 'newExplainers' ? 'explainers' : (field ?? ''));
	/** Already opened by hand before the page was ready. */
	const opened = (group: Group) => {
		if (typeof document === 'undefined') return false;
		const served = document.getElementById(`${id}-${group}`);
		return served instanceof HTMLDetailsElement && served.open;
	};
	let open = $state<Record<Group, boolean>>(
		untrack(() => ({
			style: holds('style', error?.field) || opened('style'),
			start: holds('start', error?.field) || opened('start'),
			about: holds('about', error?.field) || opened('about'),
			picture: holds('picture', error?.field) || opened('picture')
		}))
	);
	// A rejected detail must be visible, and only then can it take the focus.
	$effect.pre(() => {
		if (pictureError) open.picture = true;
		for (const group of Object.keys(groups) as Group[]) if (holds(group, error?.field)) open[group] = true;
	});
	type TextField =
		| 'setupMinutes'
		| 'explainMinutes'
		| 'edition'
		| 'year'
		| 'minAge'
		| 'bggRating'
		| 'bggUrl'
		| 'rulesUrl';
	const filled = (group: Group) => groups[group].filter((field) => current[field].length > 0).length;
	const errorAt = (field: string) => (error?.field === field ? error.message : undefined);
	const general = $derived(
		problem ??
			(error && !fields.includes(error.field ?? '') && !(Object.keys(groups) as Group[]).some((group) => holds(group, error.field)) ? error.message : null)
	);
	/** Entries from earlier can consist of characters nobody can see; the chip has to say so. */
	const unseen = (entry: string) => (isVisible(entry) ? undefined : 'nothing visible');
	const errorAtList = (field: string, sent: string[]) =>
		errorAt(field) && !sent.every(isVisible) ? 'Nobody can see one of the names. Remove the entry “nothing visible”.' : errorAt(field);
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

	/** Takes an entry into a list or out of it. */
	const toggled = <T,>(list: T[], entry: T, on: boolean): T[] =>
		on ? [...list, entry] : list.filter((other) => other !== entry);
	const follows = $derived(weightComplexity(current.weight));
	const ratingHint = $derived(
		ratedOn && current.bggRating === values.bggRating
			? `From 1 to 10, looked up on ${dayText(ratedOn)}.`
			: 'From 1 to 10. Today is kept as the day it was looked up.'
	);

	const preview = $derived(posterPreview(current, picture?.gameId ?? 0));
	const colors = ['Automatic', ...COLOR_NAMES];

	/** The address of this page, which also leads back to it after signing in. */
	const here = () => page.url.pathname + page.url.search;

	const submit: SubmitFunction = ({ formElement, formData, cancel }) => {
		if (busy) return cancel();
		busy = true;
		problem = null;
		pictureError = null;
		notice = null;
		restored = false;
		pictureLost = false;
		const sent = entered();
		if (basis !== undefined) {
			if (unanswered) basis = JSON.stringify(afterLostAnswer(JSON.parse(basis), unanswered, sent));
			formData.set('before', basis);
			unanswered = sent;
		}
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
				// If the form stays open, what was just saved is the new starting point. It need not contain what others
				// have changed: saving again finds that by itself, because this form did not touch it.
				if (basis !== undefined) basis = JSON.stringify(sent);
				unanswered = null;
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
			unanswered = null;
			await update({ reset: false });
			// Rejected: the message is about these values, which also contain what others have changed.
			if (result.type === 'failure' && basis !== undefined && result.data?.before) {
				const merged = result.data.values as GameFormValues;
				current = mergedValues(merged, sent, entered());
				pendingCategory = pendingTag = pendingExplainer = '';
				basis = result.data.before as string;
				// A location added elsewhere can only be shown, and thus sent again, once the page knows it.
				if (merged.locationIds.some((id) => !locations.some((location) => location.id === id))) await invalidateAll();
			}
			await tick();
			formElement.querySelector<HTMLElement>('[aria-invalid=true], fieldset[data-invalid]')?.focus();
		};
	};
</script>

<form method="POST" use:enhance={submit}>
	{#if general}<p class="general" role="alert">{general}</p>{/if}
	{#if restored}<p role="status">{KEPT}{pictureLost ? ` ${PICTURE_NOT_KEPT}` : ''}</p>{/if}
	{#if notice}<p role="status">{notice}</p>{/if}
	{#if basis !== undefined}<input type="hidden" name="before" value={basis} />{/if}

	<Field label="Title" error={errorAt('title')}>
		{#snippet children(control)}
			<input name="title" autocomplete="off" bind:value={current.title} {...control} />
		{/snippet}
	</Field>

	{#if locations.length}
		<fieldset
			class="counts"
			tabindex="-1"
			data-invalid={errorAt('locationIds') ? '' : undefined}
			aria-describedby={errorAt('locationIds') ? `${id}-locations-error` : undefined}
		>
			<legend>{locations.length > 1 ? 'Locations' : 'Location'}</legend>
			<!-- Says that the form asks for them, even if none is chosen. -->
			<input type="hidden" name="locations" />
			<div class="numbers">
				{#each locations as location (location.id)}
					<Toggle
						label={location.name}
						name="locationIds"
						value={location.id}
						bind:pressed={() => current.locationIds.includes(location.id),
						(on) => (current.locationIds = toggled(current.locationIds, location.id, on))}
					/>
				{/each}
			</div>
			{#if errorAt('locationIds')}
				<p class="error" id="{id}-locations-error">{errorAt('locationIds')}</p>
			{/if}
		</fieldset>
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

	<div class="complexity">
		{#if follows}
			<p class="follows" aria-live="polite">Complexity: {COMPLEXITY_LABELS[follows]}, from the number</p>
		{:else}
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
		{/if}
		<Field
			label="Number from 1 to 5 (optional)"
			hint={hint('weight', 'As on BoardGameGeek, for example 2.27. Light, medium or heavy then follows from it.')}
			error={errorAt('weight')}
		>
			{#snippet children(control)}
				<input name="weight" inputmode="decimal" autocomplete="off" bind:value={current.weight} {...control} />
			{/snippet}
		</Field>
	</div>

	<TokenField
		label="Categories"
		name="categories"
		options={categories}
		maxlength={40}
		hint={hint('categories', 'What kind of game is it? Type to find one or to create a new one.')}
		error={errorAtList('categories', values.categories)}
		note={unseen}
		bind:value={current.categories}
		bind:text={pendingCategory}
	/>

	<TokenField
		label="Tags"
		name="tags"
		options={tags}
		maxlength={40}
		hint={hint('tags', 'Whatever else you want to find again, for example Drafting, Card game or Two-player.')}
		error={errorAtList('tags', values.tags)}
		note={unseen}
		bind:value={current.tags}
		bind:text={pendingTag}
	/>

	{#snippet summary(group: Group, title: string)}
		<summary>
			<span>{title}</span>
			{#if filled(group)}<small>{filled(group)} filled in</small>{/if}
		</summary>
	{/snippet}

	{#snippet text(name: TextField, label: string, hintText?: string, inputmode?: 'numeric' | 'decimal' | 'url')}
		<Field {label} hint={hint(name as Estimable, hintText)} error={errorAt(name)}>
			{#snippet children(control)}
				<input {name} {inputmode} autocomplete="off" bind:value={current[name]} {...control} />
			{/snippet}
		</Field>
	{/snippet}

	<div class="groups">
		<details id="{id}-style" bind:open={open.style}>
			{@render summary('style', 'How it plays')}
			<div class="group">
				<Field label="Mode" hint={hint('mode')} error={errorAt('mode')}>
					{#snippet children(control)}
						<select name="mode" bind:value={current.mode} {...control}>
							<option value="">Not sure</option>
							{#each MODES as value (value)}<option {value}>{MODE_LABELS[value]}</option>{/each}
						</select>
					{/snippet}
				</Field>
				<fieldset
					class="counts"
					tabindex="-1"
					data-invalid={errorAt('feel') ? '' : undefined}
					aria-describedby={[hint('feel') && `${id}-feel-hint`, errorAt('feel') && `${id}-feel-error`]
						.filter(Boolean)
						.join(' ') || undefined}
				>
					<legend>Feel</legend>
					{#if hint('feel')}<p class="hint" id="{id}-feel-hint">{hint('feel')}</p>{/if}
					<div class="numbers">
						{#each FEELS as value (value)}
							<Toggle
								label={FEEL_LABELS[value]}
								name="feel"
								{value}
								bind:pressed={() => current.feel.includes(value),
								(on) => (current.feel = toggled(current.feel, value, on))}
							/>
						{/each}
					</div>
					{#if errorAt('feel')}<p class="error" id="{id}-feel-error">{errorAt('feel')}</p>{/if}
				</fieldset>
			</div>
		</details>

		<details id="{id}-start" bind:open={open.start}>
			{@render summary('start', 'Getting started')}
			<div class="group">
				<div class="pair">
					{@render text('setupMinutes', 'Minutes to set up', undefined, 'numeric')}
					{@render text('explainMinutes', 'Minutes to explain', undefined, 'numeric')}
				</div>
				<TokenField
					label="Who can explain the rules?"
					name="explainers"
					options={players.map(({ name }) => name)}
					maxlength={200}
					hint="Type to find a player or to add a new one."
					error={errorAtList('newExplainers', values.explainers)}
					note={unseen}
					bind:value={current.explainers}
					bind:text={pendingExplainer}
				/>
			</div>
		</details>

		<details id="{id}-about" bind:open={open.about}>
			{@render summary('about', 'Description, edition and links')}
			<div class="group">
				<Field label="Description" hint="One sentence: what is the game about?" error={errorAt('description')}>
					{#snippet children(control)}
						<textarea name="description" rows="2" bind:value={current.description} {...control}></textarea>
					{/snippet}
				</Field>
				{@render text('edition', 'Edition', 'For example Second Edition.')}
				<div class="pair">
					{@render text('year', 'Year', undefined, 'numeric')}
					{@render text('minAge', 'Minimum age', undefined, 'numeric')}
				</div>
				{@render text('bggRating', 'BoardGameGeek rating', ratingHint, 'decimal')}
				{@render text('bggUrl', 'Link to BoardGameGeek', undefined, 'url')}
				{@render text('rulesUrl', 'Link to the rules', undefined, 'url')}
			</div>
		</details>

		<details id="{id}-picture" bind:open={open.picture}>
			{@render summary('picture', 'Picture and poster')}
			<div class="group">
				<PictureField
					current={picture ? imageUrl({ id: picture.gameId, imageId: picture.imageId }, 'large') : null}
					bind:input={fileInput}
					bind:removing
					bind:error={pictureError}
				/>
				<div class="drawn">
					<div class="small" aria-hidden="true" data-testid="preview"><Poster game={preview} /></div>
					<Field label="Motif" hint="Without a picture of your own, the poster is drawn." error={errorAt('motif')}>
						{#snippet children(control)}
							<select name="motif" bind:value={current.motif} {...control}>
								<option value="">Automatic, by tags</option>
								{#each MOTIF_CHOICES as { value, label } (value)}<option {value}>{label}</option>{/each}
							</select>
						{/snippet}
					</Field>
				</div>
				<fieldset>
					<legend>Colour <span>{colors[Number(current.color)] ?? colors[0]}</span></legend>
					<div class="colors">
						{#each colors as name, n (n)}
							<label title={name}>
								<input
									type="radio"
									name="color"
									value={n ? String(n) : ''}
									class:auto={!n}
									bind:group={current.color}
									style:--color={n ? PALETTES[n - 1].sky : 'transparent'}
								/>
								<span class="visually-hidden">{name}</span>
							</label>
						{/each}
					</div>
				</fieldset>
			</div>
		</details>
	</div>

	<Field label="Note" error={errorAt('note')}>
		{#snippet children(control)}
			<textarea name="note" rows="3" bind:value={current.note} {...control}></textarea>
		{/snippet}
	</Field>

	<Field label="Played before the app?">
		{#snippet children(control)}
			<select name="playedBefore" bind:value={current.playedBefore} {...control}>
				<option value="">Not sure</option>
				<option value="yes">Yes</option>
				<option value="no">No</option>
			</select>
		{/snippet}
	</Field>

	<!-- From 720 px the preview stands beside the whole form, on a phone in its group. -->
	<div class="preview" aria-hidden="true" data-testid="preview"><div><Poster game={preview} /></div></div>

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
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s-field);
		max-width: 36rem;
	}
	.preview {
		display: none;
	}
	.drawn {
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr);
		gap: var(--s4);
		align-items: center;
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
	.complexity,
	.group {
		display: grid;
		gap: var(--s4);
	}
	.complexity .hint {
		margin-top: 0;
	}
	.follows {
		font-weight: 650;
	}
	.groups {
		border-top: 1px solid var(--line);
	}
	details {
		border-bottom: 1px solid var(--line);
	}
	summary {
		min-height: var(--control);
		padding: var(--s3) 0;
		font-weight: 650;
		cursor: pointer;
	}
	summary small {
		margin-left: var(--s2);
		color: var(--muted);
		font-size: var(--text-small);
		font-weight: 400;
	}
	.group {
		gap: var(--s-field);
		padding: var(--s2) 0 var(--s5);
	}
	.colors {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--s1);
		margin-top: var(--s1);
	}
	.colors label {
		justify-content: center;
		min-width: var(--tap);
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
	/* No colour of its own: struck through. */
	.colors .auto {
		background: linear-gradient(to top right, transparent 46%, var(--line-control) 46% 54%, transparent 54%);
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
			max-width: 56rem;
			padding-right: calc(220px + var(--s6));
		}
		.drawn {
			grid-template-columns: minmax(0, 1fr);
		}
		.small {
			display: none;
		}
		.preview {
			display: block;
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
