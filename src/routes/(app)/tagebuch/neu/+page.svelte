<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { backTo } from '#lib/games/diary.js';
	import { tabStorage, writeDraft } from '#lib/games/drafts.js';
	import { headerStyle } from '#lib/games/poster.js';
	import PlayForm, { EDIT_DRAFT } from '#lib/games/PlayForm.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	let { data }: PageProps = $props();

	let changed = $state(false);
	let chosen = $state(untrack((): number | undefined => data.gameId));
	const theme = $derived(headerStyle(data.games.find(({ id }) => id === chosen)));
</script>

<svelte:head><title>Partie eintragen – {appName}</title></svelte:head>

<LinkedSheet title="Partie eintragen" back={backTo(page.url)} {theme} unsaved={changed}>
	{#snippet children(close)}
		<PlayForm
			gameId={data.gameId}
			games={data.games}
			locations={data.locations}
			players={data.players}
			today={data.today}
			bind:changed
			bind:chosen
			cancel={close}
			done={async (result, values) => {
				if (result.type !== 'redirect') return;
				const differs = result.location.includes('gespeichert=anders');
				// Die Partie ist in einer älteren Fassung gespeichert: Das Formular dort beginnt mit den
				// jetzigen Eingaben, als Entwurf, damit sie auch ein Neuladen überstehen.
				if (differs) {
					const place = { account: data.account, url: result.location };
					writeDraft(tabStorage(), EDIT_DRAFT, place, { ...values, requestId: '' });
				}
				// Zurück soll nicht wieder ins Formular führen.
				await goto(result.location, { replace: true, refreshAll: true });
				// Erst danach: Das Blatt nähme die Meldung mit, bevor sie vorgelesen ist.
				if (!differs) showToast('Partie eingetragen');
			}}
		/>
	{/snippet}
</LinkedSheet>
