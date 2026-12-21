<!-- Manages the categories or the tags: rename, merge, delete. The page needs the actions of `label-actions`. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { gamesText } from '#lib/games/format.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import type { MotifName } from '#lib/shared/types.js';
	import NamedList from './NamedList.svelte';
	import SubPage from './SubPage.svelte';

	interface Props {
		items: { id: number; name: string; gameCount: number }[];
		/** Heading, plural. */
		title: string;
		/** Singular, in lower case. */
		noun: string;
		intro: string;
		empty: { title: string; text: string; motif: MotifName };
	}

	let { items, title, noun, intro, empty }: Props = $props();

	/** The one to merge with, as chosen in the open sheet. */
	let target = $state('');
</script>

<SubPage {title}>
	<p>{intro}</p>
	<NamedList
		{items}
		{noun}
		{empty}
		facts={({ gameCount }) => gamesText(gameCount)}
		question={({ name, gameCount }) =>
			gameCount === 0
				? `Delete “${name}”?`
				: `Delete “${name}”? ${gamesText(gameCount)} will lose this ${noun}. No game is deleted.`}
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
						await finish(`“${item.name}” has been merged into “${into}”.`);
					})}
				>
					<input type="hidden" name="id" value={item.id} />
					<Field
						label="Merge into"
						hint="Its games get the other {noun}, and “{item.name}” disappears. This can’t be undone."
					>
						{#snippet children(control)}
							<select name="targetId" required bind:value={target} {...control}>
								<option value="">Choose a {noun}</option>
								{#each items.filter(({ id }) => id !== item.id) as { id, name } (id)}
									<option value={String(id)}>{name}</option>
								{/each}
							</select>
						{/snippet}
					</Field>
					<Button type="submit" disabled={sender.busy || !target}>Merge</Button>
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
