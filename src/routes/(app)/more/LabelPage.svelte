<!-- Manages the categories or the tags: rename, merge, delete. The page needs the actions of `label-actions`. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import type { MotifName } from '#lib/shared/types.js';
	import NamedList from './NamedList.svelte';
	import SubPage from './SubPage.svelte';

	const t = useTexts();

	interface Props {
		items: { id: number; name: string; gameCount: number }[];
		kind: 'category' | 'tag';
		/** The drawing for an empty list. */
		motif: MotifName;
	}

	let { items, kind, motif }: Props = $props();

	const words = $derived(t.labels[kind]);

	/** The one to merge with, as chosen in the open sheet. */
	let target = $state('');
</script>

<SubPage title={words.title}>
	<p>{words.intro}</p>
	<NamedList
		{items}
		{words}
		{motif}
		facts={({ gameCount }) => t.count.games(gameCount)}
		games={({ gameCount }) => gameCount}
	>
		{#snippet extra(item, finish, sender)}
			{#if items.length > 1}
				<form
					class="merge"
					method="POST"
					action="?/merge"
					use:enhance={sender.send(async () => {
						const into = items.find(({ id }) => String(id) === target)?.name;
						target = '';
						await finish(words.merged({ name: item.name, into: `${into}` }));
					})}
				>
					<input type="hidden" name="id" value={item.id} />
					<Field
						label={words.into}
						hint={words.mergeHint(item.name)}
					>
						{#snippet children(control)}
							<select name="targetId" required bind:value={target} {...control}>
								<option value="">{words.choose}</option>
								{#each items.filter(({ id }) => id !== item.id) as { id, name } (id)}
									<option value={String(id)}>{name}</option>
								{/each}
							</select>
						{/snippet}
					</Field>
					<Button type="submit" disabled={sender.busy || !target}>{words.merge}</Button>
				</form>
			{/if}
		{/snippet}
	</NamedList>
</SubPage>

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
