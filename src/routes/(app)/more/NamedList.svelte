<!--
	Manages things that only have a name (locations, players, categories): list, add, and in a sheet rename and
	delete. The sheet is in the address as `?edit=<id>`. The page needs the actions
	`create`, `rename` and `delete`.
-->
<script lang="ts" generics="T extends { id: number; name: string }">
	import { tick, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import NameForm from '#lib/games/NameForm.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import type { MotifName } from '#lib/shared/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../LinkedSheet.svelte';

	interface Props {
		items: T[];
		/** Singular, in lower case, for example “location”. */
		noun: string;
		/** What is shown as long as there is none. */
		empty: { title: string; text: string; motif: MotifName };
		/** Facts below the name. */
		facts?: (item: T) => string;
		/** What the confirmation of the deletion asks; otherwise only whether. */
		question?: (item: T) => string;
		/** Another action in the sheet; the function closes it after success with a message, but asks first if a changed name is in the field. */
		extra?: Snippet<[T, (message: string) => Promise<void>, Sender]>;
	}

	let { items, noun, empty, facts, question, extra }: Props = $props();

	const editing = $derived(items.find(({ id }) => String(id) === page.url.searchParams.get('edit')));
	const sender = new Sender();
	/** The sheet holds a changed name that closing would lose. */
	let renaming = $state(false);

	/**
	 * Closes the sheet after an action. Saving and deleting mean to close the sheet; a changed name is then done
	 * with or irrelevant. Another action (`discards` false, for example the main location) does not concern
	 * the name: if a changed name is still in the field, closing asks as usual before it is lost.
	 */
	async function finish(close: () => void, message: string, discards = true) {
		if (discards) renaming = false;
		close();
		await refreshAll();
		await tick();
		showToast(message);
	}
</script>

<NameForm
	action="?/create"
	label="New {noun}"
	submitLabel="Add {noun}"
	done={async (name) => {
		await refreshAll();
		showToast(`“${name}” has been added.`);
	}}
/>

{#if items.length}
	<ul>
		{#each items as item (item.id)}
			<li>
				<a href="?edit={item.id}" data-sveltekit-reset="false" onclick={() => (sender.problem = null)}>
					<span class="name">
						<b>{item.name}</b>
						{#if facts}<small>{facts(item)}</small>{/if}
					</span>
					<span class="edit">Edit</span>
				</a>
			</li>
		{/each}
	</ul>
{:else}
	<EmptyState title={empty.title} text={empty.text}>
		{#snippet picture()}<Poster game={samplePoster(empty.motif)} />{/snippet}
	</EmptyState>
{/if}

{#if editing}
	{#key editing.id}
		<LinkedSheet title={editing.name} back={page.url.pathname} unsaved={renaming}>
			{#snippet children(close)}
				{@const item = editing}
				{#if item}
					<div class="sheet">
						<NameForm
							action="?/rename"
							label="Name"
							submitLabel="Save"
							id={item.id}
							value={item.name}
							bind:changed={renaming}
							done={() => finish(close, 'Saved.')}
						/>
						{@render extra?.(item, (message) => finish(close, message, false), sender)}
						{#if sender.problem}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
						<Confirm label="Delete" question={question?.(item) ?? `Delete “${item.name}”?`}>
							<form
								method="POST"
								action="?/delete"
								use:enhance={sender.send(() => finish(close, `“${item.name}” has been deleted.`))}
							>
								<input type="hidden" name="id" value={item.id} />
								<Button type="submit" variant="danger" disabled={sender.busy}>Yes, delete</Button>
							</form>
						</Confirm>
					</div>
				{/if}
			{/snippet}
		</LinkedSheet>
	{/key}
{/if}

<style>
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		border-bottom: 1px solid var(--line);
	}
	a {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		min-height: 66px;
		padding: 9px 0;
		border-radius: var(--r-image);
		color: inherit;
		text-decoration: none;
	}
	.name {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	b {
		font-size: var(--text-strong);
		line-height: 1.2;
	}
	small {
		display: block;
		color: var(--muted);
		font-size: var(--text-small);
	}
	.edit {
		flex: none;
		font-weight: 600;
		text-decoration: underline;
	}
	.sheet {
		display: grid;
		gap: var(--s5);
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
</style>
