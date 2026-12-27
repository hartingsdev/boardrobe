<!--
	Label, hint and error for an input field. The field itself comes as a snippet and takes over the
	associations:

	<Field label="Title" error={form?.error}>
		{#snippet children(control)}<input name="title" {...control} />{/snippet}
	</Field>
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Control {
		id: string;
		'aria-describedby': string | undefined;
		'aria-invalid': true | undefined;
	}
	interface Props {
		label: string;
		hint?: string;
		error?: string;
		/** The fields the error can belong to, if the controls inside do not carry their names. */
		field?: string[];
		children: Snippet<[Control]>;
	}

	let { label, hint, error, field = [], children }: Props = $props();

	const id = $props.id();
	const describedBy = $derived(
		[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
	);
</script>

<div class="field" data-invalid={error ? field.join(' ') : undefined}>
	<label for={id}>{label}</label>
	{#if hint}<p class="hint" id="{id}-hint">{hint}</p>{/if}
	{@render children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
	{#if error}<p class="error" id="{id}-error">{error}</p>{/if}
</div>

<style>
	.field {
		display: grid;
		gap: var(--s2);
		min-width: 0;
	}
	label {
		font-weight: 650;
	}
	.hint,
	.error {
		font-size: var(--text-small);
	}
	.hint {
		color: var(--muted);
	}
	.error {
		color: var(--danger);
		font-weight: 600;
	}
</style>
