<script lang="ts">
	import { untrack } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { backTo } from '#lib/games/diary.js';
	import { tabStorage, writeDraft } from '#lib/games/drafts.js';
	import { showUnsaved } from '#lib/games/submit.js';
	import { headerStyle } from '#lib/games/poster.js';
	import PlayForm, { EDIT_DRAFT } from '#lib/games/PlayForm.svelte';
	import { MEEPLE } from '#lib/games/scenes.js';
	import { useTexts } from '#lib/texts/context.js';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	let changed = $state(false);
	let onItsWay = $state(false);
	let chosen = $state(untrack((): number | undefined => data.gameId));
	const theme = $derived(headerStyle(data.games.find(({ id }) => id === chosen)));
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.playForm.logTitle, app: appName })}</title></svelte:head>

<LinkedSheet title={t.playForm.logTitle} back={backTo(page.url)} {theme} unsaved={changed} {onItsWay}>
	{#snippet children(close)}
		<PlayForm
			gameId={data.gameId}
			games={data.games}
			locations={data.locations}
			places={data.places}
			players={data.players}
			today={data.today}
			bind:changed
			bind:onItsWay
			bind:chosen
			cancel={close}
			done={async (result, values, left) => {
				if (result.type !== 'redirect') return;
				const differs = result.location.includes('saved=differently');
				// The play is saved in an older version: the form there starts with the current inputs, as a
				// draft, so that they also survive a reload.
				if (differs) {
					const place = { account: data.account, url: result.location };
					writeDraft(tabStorage(), EDIT_DRAFT, place, { ...values, requestId: '' });
				}
				// Whoever has left stays where they are, and sees what is new there.
				if (left) {
					if (differs) showUnsaved(t, t.playForm.savedBeforeLeft, result.location);
					return refreshAll();
				}
				// Back should not lead into the form again.
				await goto(result.location, { replace: true, refreshAll: true, reset: false });
				// Only afterwards: the sheet would take the message with it before it has been read out.
				if (!differs) showToast(t.playForm.logged, MEEPLE);
			}}
		/>
	{/snippet}
</LinkedSheet>
