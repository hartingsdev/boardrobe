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
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { focusIfLost, neighbourOf } from '#lib/ui/focus.js';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../LinkedSheet.svelte';

	const t = useTexts();

	interface Props {
		items: T[];
		/** The sentences about this kind of thing. */
		words: {
			new: string;
			add: string;
			/** What is shown as long as there is none, with the drawing `motif`. */
			emptyTitle: string;
			emptyText: string;
			deleteQuestion: (item: { name: string; games: number }) => string;
		};
		motif: MotifName;
		/** Facts below the name. */
		facts?: (item: T) => string;
		/** How many games would lose it on deleting; the question says so. */
		games?: (item: T) => number;
		/** Another action in the sheet; the function closes it after success with a message, but asks first if a changed name is in the field. */
		extra?: Snippet<[T, (message: string) => Promise<void>, Sender]>;
	}

	let { items, words, motif, facts, games, extra }: Props = $props();

	const editing = $derived(items.find(({ id }) => String(id) === page.url.searchParams.get('edit')));
	const sender = new Sender(t);
	let list = $state<HTMLElement>();
	/** The row to go on from if the one whose sheet was open is gone. */
	let next: ReturnType<typeof neighbourOf> | undefined;
	// The sheet closes and the list is loaded anew, and either may come last. Only then is the focus lost.
	$effect(() => {
		void [items, editing];
		if (next) void tick().then(() => focusIfLost(next?.()));
	});
	/** The sheet holds a changed name that closing would lose. */
	let renaming = $state(false);
	/** That name is being sent, so that closing loses nothing. */
	let renameOnItsWay = $state(false);

	/**
	 * Closes the sheet after an action. Saving and deleting mean to close the sheet; a changed name is then done
	 * with or irrelevant. Another action (`discards` false, for example the main location) does not concern
	 * the name: if a changed name is still in the field, closing asks as usual before it is lost.
	 */
	async function finish(close: () => void, message: string, discards = true) {
		if (discards) renaming = false;
		next = neighbourOf(list?.querySelector(`a[href="?edit=${editing?.id}"]`));
		close();
		await refreshAll();
		showToast(message);
	}
</script>

<NameForm
	action="?/create"
	label={words.new}
	submitLabel={words.add}
	done={async (name) => {
		await refreshAll();
		showToast(t.named.added(name));
	}}
/>

{#if items.length}
	<ul bind:this={list}>
		{#each items as item (item.id)}
			<li>
				<a href="?edit={item.id}" data-sveltekit-reset="false" onclick={() => {
						sender.problem = null;
						next = undefined;
					}}>
					<span class="name">
						<b>{item.name}</b>
						{#if facts}<small>{facts(item)}</small>{/if}
					</span>
					<span class="edit">{t.common.edit}</span>
				</a>
			</li>
		{/each}
	</ul>
{:else}
	<EmptyState title={words.emptyTitle} text={words.emptyText}>
		{#snippet picture()}<Poster game={samplePoster(motif)} />{/snippet}
	</EmptyState>
{/if}

{#if editing}
	{#key editing.id}
		<LinkedSheet title={editing.name} back={page.url.pathname} unsaved={renaming} onItsWay={renameOnItsWay}>
			{#snippet children(close)}
				{@const item = editing}
				{#if item}
					<div class="sheet">
						<NameForm
							action="?/rename"
							label={t.common.name}
							submitLabel={t.common.save}
							id={item.id}
							value={item.name}
							bind:changed={renaming}
							bind:onItsWay={renameOnItsWay}
							done={async (_, left) => {
								if (!left) return finish(close, t.common.saved);
								// Whoever has left may have another name open by now: that one stays as it is.
								await refreshAll();
								showToast(t.common.saved);
							}}
						/>
						{@render extra?.(item, (message) => finish(close, message, false), sender)}
						{#if sender.problem}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
						<Confirm label={t.common.delete} question={words.deleteQuestion({ name: item.name, games: games?.(item) ?? 0 })} busy={sender.busy}>
							<form
								method="POST"
								action="?/delete"
								use:enhance={sender.send(() => finish(close, t.common.deleted(item.name)))}
							>
								<input type="hidden" name="id" value={item.id} />
								<Button type="submit" variant="danger" busy={sender.busy}>{t.common.confirmDelete}</Button>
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
