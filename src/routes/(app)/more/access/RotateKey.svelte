<!-- The button “Rotate” of a key; pressed, it asks for the new end and says that the old key stops. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Sender } from '#lib/games/sender.svelte.js';
	import type { Lifetime } from '#lib/shared/key-life.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import KeyLife from './KeyLife.svelte';

	const t = useTexts();

	interface Props {
		id: number;
		name: string;
		/** The template the key has so far. */
		lifetime: Lifetime;
		today: string;
		/** Whether it is asking right now. */
		asking: boolean;
		/** A key is on its way: no other one can be asked for. */
		locked: boolean;
		/** The request is on its way; the result is called once it has been answered. */
		onsent: () => () => void;
		/** Gets the new key, which exists only here. */
		onrotated: (key: { name: string; secret: string }) => Promise<void>;
	}

	let { id, name, lifetime, today, asking = $bindable(), locked, onsent, onrotated }: Props = $props();

	const uid = $props.id();
	let root: HTMLElement;
	let values = $state(untrack(() => ({ lifetime, until: '' })));
	const sender = new Sender(t);
	const send = sender.send(async (result) => {
		if (result.type !== 'success' || !result.data) return;
		const { name, secret } = result.data as { name: string; secret: string };
		asking = false;
		await onrotated({ name, secret });
	});

	async function ask(value: boolean) {
		// What was confirmed is under way.
		if (sender.busy || (value && locked)) return;
		asking = value;
		sender.problem = null;
		values = { lifetime, until: '' };
		await tick();
		root.querySelector<HTMLElement>('select, button')?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !asking) return;
		event.preventDefault();
		void ask(false);
	}
</script>

<!-- As in `Confirm`: the question names the group, and Escape takes it back. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={root} class:asking role={asking ? 'group' : undefined} aria-labelledby={asking ? uid : undefined} {onkeydown}>
	{#if asking}
		<form
			method="POST"
			action="?/rotate"
			{@attach sender.corrections}
			use:enhance={async (input) => {
				if (locked) return input.cancel();
				const answer = await send(input);
				if (!answer) return;
				const answered = onsent();
				return async (output) => {
					try {
						await answer(output);
					} finally {
						answered();
					}
				};
			}}
		>
			<p id={uid}><b>{t.access.rotateQuestion(name)}</b> {t.access.rotateText}</p>
			<input type="hidden" name="id" value={id} />
			<KeyLife bind:lifetime={values.lifetime} bind:until={values.until} {today} {sender} />
			{#if sender.problem && !sender.problem.field}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
			<div class="choice">
				<Button busy={sender.busy} onclick={() => ask(false)}>{t.common.cancel}</Button>
				<Button type="submit" variant="primary" busy={locked}>{t.access.confirmRotate}</Button>
			</div>
		</form>
	{:else}
		<Button aria-label={t.access.rotateNamed(name)} busy={locked} onclick={() => ask(true)}>{t.access.rotate}</Button>
	{/if}
</div>

<style>
	.asking {
		flex-basis: 100%;
	}
	form {
		display: grid;
		gap: var(--s3);
		min-width: 0;
	}
	.choice {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
</style>
