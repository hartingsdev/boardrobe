<!-- Form with exactly one name, for creating or renaming. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Sender } from '#lib/games/sender.svelte.js';
	import LeaveGuard from '#lib/games/LeaveGuard.svelte';
	import { keepDraft } from '#lib/games/submit.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	const t = useTexts();

	interface Props {
		action: string;
		label: string;
		submitLabel: string;
		/** Number of what is being renamed. */
		id?: number;
		value?: string;
		/** `left`: the form has been left while the name was being sent. */
		done: (name: string, left: boolean) => void | Promise<void>;
		/** Whether the name differs from the initial value, so that the field holds something closing would lose. */
		changed?: boolean;
		/** Whether exactly this name is being sent. */
		onItsWay?: boolean;
	}

	let { action, label, submitLabel, id, value = '', done, changed = $bindable(false), onItsWay = $bindable(false) }: Props = $props();

	let name = $state(untrack(() => value));
	let restored = $state(false);
	const sender = new Sender(t);
	$effect(() => {
		changed = name.trim() !== value.trim();
	});
	/** What was sent last. */
	let sent = $state<string | null>(null);
	$effect(() => {
		onItsWay = sender.busy && name.trim() === sent;
	});
	const draft = keepDraft(
		untrack(() => `name-${action}`),
		() => name,
		(stored: string) => {
			name = stored;
			restored = true;
		},
		{ edits: untrack(() => id !== undefined) }
	);
</script>

<form
	method="POST"
	{action}
	{@attach sender.corrections}
	use:enhance={(input) => {
		restored = false;
		if (!sender.busy) sent = name.trim();
		return sender.send(async () => {
			const saved = name.trim();
			// Once left, `changed` may already stand for another name.
			if (!draft.left) {
				name = value;
				// Right away, not only on the next run: `done` may already close a sheet that would otherwise still ask.
				changed = false;
			}
			await done(saved, draft.left);
		}, draft)(input);
	}}
>
	{#if restored}<p role="status">{t.common.entriesKept}</p>{/if}
	{#if id !== undefined}<input type="hidden" name="id" value={id} />{/if}
	<div class="row">
		<Field {label} error={sender.problem?.field ? sender.problem.message : undefined}>
			{#snippet children(control)}
				<input name="name" autocomplete="off" maxlength="200" bind:value={name} {...control} />
			{/snippet}
		</Field>
		<Problem text={sender.problem?.field ? null : sender.problem?.message} />
		<Button type="submit" variant="primary" busy={sender.busy}>{submitLabel}</Button>
	</div>
</form>

<LeaveGuard unsaved={name.trim() !== value.trim()} onItsWay={() => sender.busy && name.trim() === sent} onlyAnew />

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
