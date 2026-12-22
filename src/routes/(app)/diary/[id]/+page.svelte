<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance, type ActionResult } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { backTo } from '#lib/games/diary.js';
	import { headerStyle } from '#lib/games/poster.js';
	import PlayForm from '#lib/games/PlayForm.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import { focusIfLost, neighbourOf } from '#lib/ui/focus.js';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	const action = (name: string) => `?/${name}${page.url.search.replace('?', '&')}`;
	let changed = $state(false);
	let onItsWay = $state(false);
	let chosen = $state(untrack((): number | undefined => data.play.game.id));
	const theme = $derived(headerStyle(data.games.find(({ id }) => id === chosen)));
	const removal = new Sender(t);

	/** This play in the diary below. */
	const row = (id: number) => document.querySelector(`li a[href="/diary/${id}"], li a[href^="/diary/${id}?"]`);

	const done = (message: string) => async (result: ActionResult, left = false) => {
		if (result.type !== 'redirect') return;
		if (left) return refreshAll();
		const { id } = data.play;
		const next = neighbourOf(row(id));
		await goto(result.location, { replace: true, refreshAll: true, reset: false });
		// With another date it is elsewhere in the list, deleted it is gone.
		focusIfLost(row(id) ?? next());
		// Only afterwards: the sheet would take the message with it before it has been read out.
		showToast(message);
	};
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.playForm.editTitle, app: appName })}</title></svelte:head>

<LinkedSheet title={t.playForm.editTitle} back={backTo(page.url)} {theme} unsaved={changed} {onItsWay}>
	{#snippet children(close)}
		{#key data.play.id}
			<PlayForm
				play={data.play}
				games={data.games}
				locations={data.locations}
				places={data.places}
				players={data.players}
				today={data.today}
				action={action('save')}
				notice={page.url.searchParams.has('saved')
					? (restored) =>
							restored
								? t.playForm.savedBeforeRestored
								: t.playForm.savedBefore
					: undefined}
				bind:changed
				bind:onItsWay
				bind:chosen
				cancel={close}
				done={(result, _, left) => done(t.common.saved)(result, left)}
			/>
		{/key}
		<div class="remove">
			{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
			<Confirm label={t.common.delete} question={t.playForm.deleteQuestion} busy={removal.busy}>
				<form method="POST" action={action('delete')} use:enhance={removal.send((result) => done(t.playForm.deleted)(result))}>
					<Button type="submit" variant="danger" busy={removal.busy}>{t.common.confirmDelete}</Button>
				</form>
			</Confirm>
		</div>
	{/snippet}
</LinkedSheet>

<style>
	.remove {
		/* Above the sticky row of buttons of the form */
		position: relative;
		margin-top: var(--s4);
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	.remove [role='alert'] {
		margin-bottom: var(--s2);
		color: var(--danger);
		font-weight: 600;
	}
</style>
