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
		// Erst danach: Das Blatt nähme die Meldung mit, bevor sie vorgelesen ist.
		showToast(message);
	};
</script>

<svelte:head><title>Partie bearbeiten – {appName}</title></svelte:head>

<LinkedSheet title="Partie bearbeiten" back={backTo(page.url)} {theme} unsaved={changed}>
	{#snippet children(close)}
		{#key data.play.id}
			<PlayForm
				play={data.play}
				games={data.games}
				locations={data.locations}
				players={data.players}
				today={data.today}
				action={action('speichern')}
				notice={page.url.searchParams.has('gespeichert')
					? (restored) =>
							restored
								? 'Diese Partie war schon gespeichert. Hier stehen deine neuen Angaben, sie gelten erst mit „Speichern“.'
								: 'Diese Partie war schon gespeichert, aber ohne deine letzte Änderung. Trag sie hier nach.'
					: undefined}
				bind:changed
				bind:chosen
				cancel={close}
				done={done('Gespeichert.')}
			/>
		{/key}
		<div class="remove">
			{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
			<Confirm label="Löschen" question="Partie löschen?">
				<form method="POST" action={action('loeschen')} use:enhance={removal.send(done('Partie gelöscht.'))}>
					<Button type="submit" variant="danger" disabled={removal.busy}>Ja, löschen</Button>
				</form>
			</Confirm>
		</div>
	{/snippet}
</LinkedSheet>

<style>
	.remove {
		/* Über der festen Knopfzeile des Formulars */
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
