<script lang="ts">
	import { page } from '$app/state';
	import { expansionValues } from '#lib/games/expansion-form.js';
	import ExpansionForm from '#lib/games/ExpansionForm.svelte';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../../nav.js';

	let { data }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));
</script>

<svelte:head><title>Add expansion – {appName}</title></svelte:head>

<PageBar title="Add expansion" back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<p>For {data.game.title}</p>
<ExpansionForm
	values={expansionValues()}
	submitLabel="Add expansion"
	cancelHref="/games/{data.game.id}{query}"
	done={(name) => `“${name}” added.`}
/>

<style>
	p {
		margin-bottom: var(--s4);
		color: var(--muted);
		overflow-wrap: anywhere;
	}
</style>
