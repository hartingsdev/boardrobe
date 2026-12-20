<!-- Form for adding and changing an expansion; checks nothing itself, the domain logic does that. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { ExpansionFormValues } from '#lib/games/expansion-form.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';

	interface Props {
		/** Initial values; after that, whatever is in the form counts. */
		values: ExpansionFormValues;
		action?: string;
		submitLabel: string;
		cancelHref: string;
		/** Message after saving. */
		done: (name: string) => string;
	}

	let { values, action, submitLabel, cancelHref, done }: Props = $props();

	let current = $state(untrack(() => ({ ...values })));
	let restored = $state(false);
	const draft = keepDraft(
		'expansion',
		() => $state.snapshot(current),
		(stored) => {
			current = { ...current, ...stored };
			restored = true;
		}
	);
	const sender = new Sender();
	const general = $derived(
		sender.problem && !sender.at(...Object.keys(values)) ? sender.problem.message : null
	);

	const submit = sender.send(async (result) => {
		if (result.type !== 'redirect') return;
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
	use:enhance={(input) => {
		restored = false;
		return submit(input);
	}}
>
	{#if general}<p class="general" role="alert">{general}</p>{/if}
	{#if restored}<p role="status">{KEPT}</p>{/if}

	<Field label="Name" hint="Without the title of the game." error={sender.at('name')}>
		{#snippet children(control)}
			<input name="name" autocomplete="off" bind:value={current.name} {...control} />
		{/snippet}
	</Field>
	{@render number('year', 'Year')}
	<Field label="Link to the rules" error={sender.at('rulesUrl')}>
		{#snippet children(control)}
			<input name="rulesUrl" inputmode="url" autocomplete="off" bind:value={current.rulesUrl} {...control} />
		{/snippet}
	</Field>
	<p>What changes with it? Leave empty what stays the same.</p>
	<div class="pair">
		{@render number('minPlayers', 'Minimum players')}
		{@render number('maxPlayers', 'Maximum players')}
	</div>
	<div class="pair">
		{@render number('minMinutes', 'Minimum minutes')}
		{@render number('maxMinutes', 'Maximum minutes')}
	</div>

	<div class="buttons">
		<Button type="submit" variant="primary" disabled={sender.busy}>{submitLabel}</Button>
		<Button href={cancelHref}>Cancel</Button>
	</div>
</form>

<style>
	form {
		display: grid;
		gap: var(--s-field);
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
		align-items: start;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
