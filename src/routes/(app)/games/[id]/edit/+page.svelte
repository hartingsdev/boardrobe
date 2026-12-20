<script lang="ts">
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { formValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	let { data, form }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));
</script>

<svelte:head><title>Edit {data.game.title} – {appName}</title></svelte:head>

<PageBar title="Edit game" back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<GameForm
	values={form?.values ?? formValues(data.game)}
	locations={data.locations}
	categories={data.categories}
	players={data.players}
	estimated={data.game.estimated}
	ratedOn={data.game.bggRatedOn}
	error={form}
	submitLabel="Save"
	cancelHref="/games/{data.game.id}{query}"
	done={() => 'Saved.'}
	picture={{ gameId: data.game.id, imageId: data.game.imageId }}
/>
