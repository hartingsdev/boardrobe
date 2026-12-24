<!-- Form for adding and changing an expansion; checks nothing itself, the domain logic does that. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import type { ExpansionFormValues } from '#lib/games/expansion-form.js';
	import LeaveGuard from '#lib/games/LeaveGuard.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft } from '#lib/games/submit.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';

	const t = useTexts();

	interface Props {
		/** Initial values; after that, whatever is in the form counts. */
		values: ExpansionFormValues;
		action?: string;
		submitLabel: string;
		cancelHref: string;
		/** Message after saving. */
		done: (name: string) => string;
		/** Whether this changes an expansion that exists. */
		edits?: boolean;
	}

	let { values, action, submitLabel, cancelHref, done, edits = false }: Props = $props();

	let current = $state(untrack(() => ({ ...values })));
	let restored = $state(false);
	const draft = keepDraft(
		'expansion',
		() => $state.snapshot(current),
		(stored) => {
			current = { ...current, ...stored };
			restored = true;
		},
		{ edits: untrack(() => edits) }
	);
	const sender = new Sender(t);
	const general = $derived(
		sender.problem && !sender.at(...Object.keys(values)) ? sender.problem.message : null
	);

	const differs = (from: ExpansionFormValues) =>
		(Object.keys(from) as (keyof ExpansionFormValues)[]).some((name) => current[name].trim() !== from[name].trim());
	const changed = $derived(differs(values));
	/** What was sent last. */
	let sent: ExpansionFormValues | null = null;

	const submit = sender.send(async (result) => {
		if (result.type !== 'redirect') return;
		// Whoever has left stays where they are, and sees what is new there.
		if (draft.left) return refreshAll();
		const message = done(current.name.trim());
		// Back should not lead into the form again.
		await goto(result.location, { replace: true, refreshAll: true });
		// Only there: the new page lies over everything as a dialog and has to read out the message itself.
		showToast(message);
	}, draft);
</script>

{#snippet number(name: keyof ExpansionFormValues, label: string)}
	<Field {label} error={sender.at(name)}>
		{#snippet children(control)}
			<input {name} inputmode="numeric" autocomplete="off" bind:value={current[name]} {...control} />
		{/snippet}
	</Field>
{/snippet}

<form
	method="POST"
	{action}
	{@attach sender.corrections}
	use:enhance={(input) => {
		restored = false;
		if (!sender.busy) sent = $state.snapshot(current);
		return submit(input);
	}}
>
	{#if restored}<p role="status">{t.common.entriesKept}</p>{/if}

	<Field label={t.common.name} hint={t.expansionForm.nameHint} error={sender.at('name')}>
		{#snippet children(control)}
			<input name="name" autocomplete="off" bind:value={current.name} {...control} />
		{/snippet}
	</Field>
	{@render number('year', t.gameForm.year)}
	<Field label={t.gameForm.rulesUrl} error={sender.at('rulesUrl')}>
		{#snippet children(control)}
			<input name="rulesUrl" inputmode="url" autocomplete="off" bind:value={current.rulesUrl} {...control} />
		{/snippet}
	</Field>
	<p>{t.expansionForm.changes}</p>
	<div class="pair">
		{@render number('minPlayers', t.gameForm.minPlayers)}
		{@render number('maxPlayers', t.gameForm.maxPlayers)}
	</div>
	<div class="pair">
		{@render number('minMinutes', t.gameForm.minMinutes)}
		{@render number('maxMinutes', t.gameForm.maxMinutes)}
	</div>

	<Problem text={general} />
	<div class="buttons">
		<Button type="submit" variant="primary" busy={sender.busy}>{submitLabel}</Button>
		<Button href={cancelHref}>{t.common.cancel}</Button>
	</div>
</form>
<LeaveGuard unsaved={changed} onItsWay={() => sender.busy && sent !== null && !differs(sent)} />

<style>
	form {
		display: grid;
		gap: var(--s-field);
		max-width: 36rem;
	}
	.pair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s3);
		align-items: start;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
