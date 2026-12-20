<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance, type ActionResult } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { backTo } from '#lib/games/diary.js';
	import { headerStyle } from '#lib/games/poster.js';
	import PlayForm from '#lib/games/PlayForm.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	let { data }: PageProps = $props();

	const action = (name: string) => `?/${name}${page.url.search.replace('?', '&')}`;
	let changed = $state(false);
	let chosen = $state(untrack((): number | undefined => data.play.game.id));
	const theme = $derived(headerStyle(data.games.find(({ id }) => id === chosen)));
	const removal = new Sender();

	const done = (message: string) => async (result: ActionResult) => {
		if (result.type !== 'redirect') return;
		await goto(result.location, { replace: true, refreshAll: true });
		// Only afterwards: the sheet would take the message with it before it has been read out.
		showToast(message);
	};
</script>

<svelte:head><title>Edit play – {appName}</title></svelte:head>

<LinkedSheet title="Edit play" back={backTo(page.url)} {theme} unsaved={changed}>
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
								? 'This play was already saved. These are your new details. They only count once you choose “Save”.'
								: 'This play was already saved, but without your last change. Add it here.'
					: undefined}
				bind:changed
				bind:chosen
				cancel={close}
				done={done('Saved.')}
			/>
		{/key}
		<div class="remove">
			{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
			<Confirm label="Delete" question="Delete this play?">
				<form method="POST" action={action('delete')} use:enhance={removal.send(done('Play deleted.'))}>
					<Button type="submit" variant="danger" disabled={removal.busy}>Yes, delete</Button>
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
