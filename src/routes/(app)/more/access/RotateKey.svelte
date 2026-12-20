<!-- The button “Rotate” of a key; pressed, it asks for the new end and what happens to the old key. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Sender } from '#lib/games/sender.svelte.js';
	import type { Lifetime } from '#lib/key-life.js';
	import Button from '#lib/ui/Button.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import KeyLife from './KeyLife.svelte';

	interface Props {
		id: number;
		name: string;
		/** The template the key has so far. */
		lifetime: Lifetime;
		expired: boolean;
		today: string;
		/** Gets the new key, which exists only here. */
		onrotated: (key: { name: string; secret: string; old: string }) => Promise<void>;
	}

	let { id, name, lifetime, expired, today, onrotated }: Props = $props();

	let root: HTMLElement;
	let asking = $state(false);
	let values = $state(untrack(() => ({ lifetime, until: '' })));
	let old = $state<'later' | 'now'>('later');
	const sender = new Sender();

	async function ask(value: boolean) {
		asking = value;
		sender.problem = null;
		values = { lifetime, until: '' };
		old = 'later';
		await tick();
		root.querySelector<HTMLElement>('select, button')?.focus();
	}
</script>

<div bind:this={root} class:asking>
	{#if asking}
		<form
			method="POST"
			action="?/rotate"
			use:enhance={sender.send(async (result) => {
				if (result.type !== 'success' || !result.data) return;
				const { name, secret, old } = result.data as { name: string; secret: string; old: string };
				asking = false;
				await onrotated({ name, secret, old });
			})}
		>
			<p><b>Replace “{name}” with a new key?</b> Name and rights stay the same.</p>
			<input type="hidden" name="id" value={id} />
			<KeyLife bind:lifetime={values.lifetime} bind:until={values.until} {today} {sender} />
			{#if !expired}
				<Segmented
					label="When should the old key stop?"
					name="old"
					options={[
						{ value: 'later', label: 'In 24 hours' },
						{ value: 'now', label: 'At once' }
					]}
					bind:value={old}
				/>
			{/if}
			{#if sender.problem && !sender.problem.field}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
			<div class="choice">
				<Button onclick={() => ask(false)}>Cancel</Button>
				<Button type="submit" variant="primary" disabled={sender.busy}>Yes, rotate</Button>
			</div>
		</form>
	{:else}
		<Button aria-label="Rotate: {name}" onclick={() => ask(true)}>Rotate</Button>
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
