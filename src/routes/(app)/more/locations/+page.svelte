<script lang="ts">
	import { enhance } from '$app/forms';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	const t = useTexts();

	let { data }: PageProps = $props();
</script>

<SubPage title={t.more.locations}>
	<p>{t.locations.intro}</p>
	<NamedList
		items={data.locations}
		words={t.locations}
		motif="castle"
		facts={({ isMain, gameCount }) => t.locations.facts({ isMain, games: gameCount })}
	>
		{#snippet extra(location, finish, sender)}
			{#if !location.isMain}
				<form
					method="POST"
					action="?/main"
					use:enhance={sender.send(() => finish(t.locations.nowMain(location.name)))}
				>
					<input type="hidden" name="id" value={location.id} />
					<Button type="submit" disabled={sender.busy}>{t.locations.makeMain}</Button>
				</form>
			{/if}
		{/snippet}
	</NamedList>
</SubPage>
