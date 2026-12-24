<script lang="ts">
	import { submittedValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import { useTexts } from '#lib/texts/context.js';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	const t = useTexts();

	let { data, form }: PageProps = $props();

	const main = $derived(data.locations.find((location) => location.isMain) ?? data.locations[0]);
	const blank = $derived({ ...submittedValues(), title: data.title, locationIds: [main.id] });
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.gameForm.addTitle, app: appName })}</title></svelte:head>

<PageBar title={t.gameForm.addTitle} back={{ href: '/games', label: t.games.title }} />
<GameForm
	values={form?.values ?? blank}
	{blank}
	locations={data.locations}
	categories={data.categories}
	tags={data.tags}
	players={data.players}
	error={form}
	submitLabel={t.gameForm.addTitle}
	cancelHref="/games"
	done={t.gameForm.added}
/>
