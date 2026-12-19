<!-- Formular mit genau einem Namen, zum Anlegen oder Umbenennen. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';

	interface Props {
		action: string;
		label: string;
		submitLabel: string;
		/** Nummer dessen, was umbenannt wird. */
		id?: number;
		value?: string;
		done: (name: string) => void | Promise<void>;
		/** Ob der Name vom Anfangswert abweicht, also etwas im Feld steht, das beim Schließen verloren ginge. */
		changed?: boolean;
	}

	let { action, label, submitLabel, id, value = '', done, changed = $bindable(false) }: Props = $props();

	let name = $state(untrack(() => value));
	let restored = $state(false);
	const sender = new Sender();
	$effect(() => {
		changed = name.trim() !== value.trim();
	});
	const draft = keepDraft(
		untrack(() => `name-${action}`),
		() => name,
		(stored: string) => {
			name = stored;
			restored = true;
		}
	);
</script>

<form
	method="POST"
	{action}
	use:enhance={(input) => {
		restored = false;
		return sender.send(async () => {
			const saved = name.trim();
			name = value;
			// Gleich, nicht erst mit dem nächsten Durchlauf: `done` schließt vielleicht schon ein Blatt, das sonst noch fragte.
			changed = false;
			await done(saved);
		}, draft)(input);
	}}
>
	{#if restored}<p role="status">{KEPT}</p>{/if}
	{#if id !== undefined}<input type="hidden" name="id" value={id} />{/if}
	<div class="row">
		<Field {label} error={sender.problem?.message}>
			{#snippet children(control)}
				<input name="name" autocomplete="off" maxlength="200" bind:value={name} {...control} />
			{/snippet}
		</Field>
		<Button type="submit" variant="primary" disabled={sender.busy}>{submitLabel}</Button>
	</div>
</form>

<style>
	form {
		display: grid;
		gap: var(--s3);
	}
	.row {
		display: grid;
		gap: var(--s3);
		justify-items: start;
	}
	.row > :global(.field) {
		width: 100%;
	}
</style>
