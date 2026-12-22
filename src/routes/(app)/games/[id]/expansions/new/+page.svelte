<script lang="ts">
	import { page } from '$app/state';
	import { expansionValues } from '#lib/games/expansion-form.js';
	import ExpansionForm from '#lib/games/ExpansionForm.svelte';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { useTexts } from '#lib/texts/context.js';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.expansionForm.addTitle, app: appName })}</title></svelte:head>

<PageBar title={t.expansionForm.addTitle} back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<p>{t.expansionForm.forGame(data.game.title)}</p>
<ExpansionForm
	values={expansionValues()}
	submitLabel={t.expansionForm.addTitle}
	cancelHref="/games/{data.game.id}{query}"
	done={t.expansionForm.added}
/>

<style>
	p {
		margin-bottom: var(--s4);
		color: var(--muted);
		overflow-wrap: anywhere;
	}
</style>
