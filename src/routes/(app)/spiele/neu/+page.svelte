<script lang="ts">
	import { submittedValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const main = $derived(data.locations.find((location) => location.isMain) ?? data.locations[0]);
</script>

<svelte:head><title>Spiel hinzufügen – Brettspiele</title></svelte:head>

<div class="page-head"><h1>Spiel hinzufügen</h1></div>
<GameForm
	values={form?.values ?? { ...submittedValues(), locationId: String(main.id) }}
	locations={data.locations}
	error={form}
	submitLabel="Spiel hinzufügen"
	cancelHref="/spiele"
	done={(title) => `„${title}“ steht jetzt im Regal.`}
/>
