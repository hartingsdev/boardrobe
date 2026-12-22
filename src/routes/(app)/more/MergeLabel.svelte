<!--
	Merges a category or a tag into another one, in the sheet of the first. What is chosen and whether it is asking lives
	here, so that every sheet starts without either.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import type { Sender } from '#lib/games/sender.svelte.js';
	import type { Texts } from '#lib/texts/index.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Field from '#lib/ui/Field.svelte';

	interface Props {
		item: { id: number; name: string };
		/** All of them, this one included. */
		items: { id: number; name: string }[];
		words: Texts['labels']['category' | 'tag'];
		/** Closes the sheet with a message. */
		finish: (message: string) => Promise<void>;
		sender: Sender;
	}

	let { item, items, words, finish, sender }: Props = $props();

	let target = $state('');
	const into = $derived(items.find(({ id }) => String(id) === target)?.name ?? '');
	let asking = $state(false);
</script>

<form
	class="merge"
	method="POST"
	action="?/merge"
	use:enhance={(input) => {
		const message = words.merged({ name: item.name, into });
		return sender.send(() => finish(message))(input);
	}}
>
	<input type="hidden" name="id" value={item.id} />
	<Field label={words.into} hint={words.mergeHint(item.name)}>
		{#snippet children(control)}
			<!-- Locked while sending: the question above the pressed button names what was sent. -->
			<select name="targetId" required disabled={sender.busy} bind:value={target} onchange={() => (asking = false)} {...control}>
				<option value="">{words.choose}</option>
				{#each items.filter(({ id }) => id !== item.id) as { id, name } (id)}
					<option value={String(id)}>{name}</option>
				{/each}
			</select>
		{/snippet}
	</Field>
	<Confirm
		label={words.merge}
		question={words.mergeQuestion({ name: item.name, into })}
		variant="secondary"
		disabled={!target}
		busy={sender.busy}
		bind:asking
	>
		<Button type="submit" variant="danger" busy={sender.busy}>{words.confirmMerge}</Button>
	</Confirm>
</form>

<style>
	.merge {
		display: grid;
		gap: var(--s3);
		justify-items: start;
	}
	.merge > :global(.field) {
		width: 100%;
		overflow-wrap: anywhere;
	}
</style>
