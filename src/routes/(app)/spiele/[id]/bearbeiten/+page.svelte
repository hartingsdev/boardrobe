<script lang="ts">
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { formValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	let { data, form }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));
</script>

<svelte:head><title>{data.game.title} bearbeiten – {appName}</title></svelte:head>

<div class="page-head"><h1>Spiel bearbeiten</h1></div>
<GameForm
	values={form?.values ?? formValues(data.game)}
	locations={data.locations}
	estimated={data.game.estimated}
	error={form}
	submitLabel="Speichern"
	cancelHref="/spiele/{data.game.id}{query}"
	done={() => 'Gespeichert.'}
	picture={{ gameId: data.game.id, imageId: data.game.imageId }}
/>
