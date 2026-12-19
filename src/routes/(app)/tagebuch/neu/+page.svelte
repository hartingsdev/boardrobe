<script lang="ts">
	import { goto } from '$app/navigation';
	import PlayForm from '#lib/games/PlayForm.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import PlaySheet from '../PlaySheet.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Partie eintragen – Brettspiele</title></svelte:head>

<PlaySheet title="Partie eintragen">
	{#snippet children(close)}
		<PlayForm
			gameId={data.gameId}
			games={data.games}
			locations={data.locations}
			players={data.players}
			today={data.today}
			cancel={close}
			done={async (result) => {
				if (result.type !== 'redirect') return;
				// Zurück soll nicht wieder ins Formular führen.
				await goto(result.location, { replace: true, refreshAll: true });
				// Erst danach: Das Blatt nähme die Meldung mit, bevor sie vorgelesen ist.
				if (!result.location.includes('gespeichert=anders')) showToast('Partie eingetragen');
			}}
		/>
	{/snippet}
</PlaySheet>
