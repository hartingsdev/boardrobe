<!--
	A game's own picture in the form: choose one or take one on a phone, view, replace, remove.
	The field has no `name`: the picture does not go with the form but afterwards as a request of its own
	(picture-upload.ts). The form reads the file from `input` when submitting, even if it was chosen
	before the page was ready.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { IMAGE_ACCEPT } from '#lib/games/picture.js';
	import { chosenProblem } from '#lib/games/picture-upload.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';

	interface Props {
		/** Address of the current picture; `null` without a picture or when adding a game. */
		current: string | null;
		/** The input field from which the form reads the chosen file. */
		input: HTMLInputElement | undefined;
		/** The current picture is removed on saving. */
		removing: boolean;
		/** Error from sending the picture; a new choice clears it. */
		error: string | null;
	}

	let { current, input = $bindable(), removing = $bindable(), error = $bindable() }: Props = $props();

	/** The chosen file. */
	let chosen = $state<File | null>(null);
	/** Message about the choice, for example too large. */
	let problem = $state<string | null>(null);
	/** Address of the preview of the chosen file. */
	let preview = $state<string | null>(null);
	/** The browser cannot show the chosen file as a picture (HEIC for example); the server decides on saving. */
	let unviewable = $state(false);
	/** The current picture could not be loaded from this address (file missing, connection lost). */
	let failedCurrent = $state<string | null>(null);
	const currentFailed = $derived(current !== null && failedCurrent === current);

	// Whoever chose a picture before the page was ready already has it in the field.
	onMount(() => read());

	function read() {
		unviewable = false;
		// With a new choice the old message from the server is outdated.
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

	// A picture the server rejected does not stay selected: the message is at the field, and another
	// picture can be chosen right away.
	$effect(() => {
		if (!error) return;
		untrack(() => {
			if (input) input.value = '';
			chosen = null;
			unviewable = false;
		});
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
		label="Your own picture (optional)"
		hint="JPEG, PNG or WebP up to 10 MB. On a phone you can also take a photo. If your sign-in expires while saving, you will have to choose the picture again."
		error={problem ?? error ?? undefined}
	>
		{#snippet children(control)}
			<input type="file" accept={IMAGE_ACCEPT} bind:this={input} onchange={read} {...control} />
		{/snippet}
	</Field>

	{#if chosen}
		{#if unviewable}
			<p class="hint">This picture can’t be previewed here. The app checks it when you save.</p>
		{:else if preview}
			<img src={preview} alt="Preview of the chosen file" onerror={() => (unviewable = true)} />
		{/if}
	{:else if current && !removing}
		{#if currentFailed}
			<p class="hint">The saved picture can’t be loaded right now. You can choose a new one or remove it.</p>
		{:else}
			<img src={current} alt="Currently saved" onerror={() => (failedCurrent = current)} />
		{/if}
	{/if}

	{#if chosen || (current && !removing && !currentFailed)}
		<p class="hint">With your own picture, the poster only sets the colours.</p>
	{/if}

	{#if chosen}
		<div class="actions">
			<Button onclick={discard}>Discard choice</Button>
		</div>
	{:else if current && removing}
		<p role="status">The picture will be removed when you save.</p>
		<div class="actions">
			<Button onclick={() => (removing = false)}>Keep picture</Button>
		</div>
	{:else if current}
		<div class="actions">
			<Button onclick={() => (removing = true)}>Remove picture</Button>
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
