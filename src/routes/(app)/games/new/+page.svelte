<script lang="ts">
	import { submittedValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	let { data, form }: PageProps = $props();

	const main = $derived(data.locations.find((location) => location.isMain) ?? data.locations[0]);
</script>

<svelte:head><title>Add game – {appName}</title></svelte:head>

<div class="page-head"><h1>Add game</h1></div>
<GameForm
	values={form?.values ?? { ...submittedValues(), title: data.title, locationIds: [main.id] }}
	locations={data.locations}
	categories={data.categories}
	tags={data.tags}
	players={data.players}
	error={form}
	submitLabel="Add game"
	cancelHref="/games"
	done={(title) => `“${title}” is now on the shelf.`}
/>
