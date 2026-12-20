<script lang="ts">
	import { enhance } from '$app/forms';
	import { gamesText } from '#lib/games/format.js';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** The category to merge with, as chosen in the open sheet. */
	let target = $state('');
</script>

<SubPage title="Categories">
	<p>What kind of games you have. You can also create new ones directly while filling in a game.</p>
	<NamedList
		items={data.categories}
		noun="category"
		empty={{
			title: 'No category yet',
			text: 'Start with a kind of game you often look for, for example “Family”.',
			motif: 'gem'
		}}
		facts={({ gameCount }) => gamesText(gameCount)}
		question={({ name, gameCount }) =>
			gameCount === 0
				? `Delete “${name}”?`
				: `Delete “${name}”? ${gamesText(gameCount)} will lose this category. No game is deleted.`}
	>
		{#snippet extra(category, finish, sender)}
			{#if data.categories.length > 1}
				<form
					class="merge"
					method="POST"
					action="?/merge"
					use:enhance={sender.send(async () => {
						const into = data.categories.find(({ id }) => String(id) === target)?.name;
						target = '';
						await finish(`“${category.name}” has been merged into “${into}”.`);
					})}
				>
					<input type="hidden" name="id" value={category.id} />
					<Field
						label="Merge into"
						hint="Its games get the other category, and “{category.name}” disappears. This can’t be undone."
					>
						{#snippet children(control)}
							<select name="targetId" required bind:value={target} {...control}>
								<option value="">Choose a category</option>
								{#each data.categories.filter(({ id }) => id !== category.id) as { id, name } (id)}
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
