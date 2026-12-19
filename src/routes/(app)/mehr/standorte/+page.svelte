<script lang="ts">
	import { enhance } from '$app/forms';
	import Button from '#lib/ui/Button.svelte';
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="Standorte">
	<p>Orte, an denen deine Spiele stehen. Spiele außerhalb des Hauptstandorts tragen ihren Ort auf der Schachtel.</p>
	<NamedList
		items={data.locations}
		noun="Standort"
		empty="Noch kein Standort."
		facts={({ isMain, gameCount }) =>
			`${isMain ? 'Hauptstandort, ' : ''}${gameCount === 1 ? '1 Spiel' : `${gameCount} Spiele`}`}
	>
		{#snippet extra(location, finish, sender)}
			{#if !location.isMain}
				<form
					method="POST"
					action="?/hauptstandort"
					use:enhance={sender.send(() => finish(`„${location.name}“ ist jetzt der Hauptstandort.`))}
				>
					<input type="hidden" name="id" value={location.id} />
					<Button type="submit" disabled={sender.busy}>Als Hauptstandort festlegen</Button>
				</form>
			{/if}
		{/snippet}
	</NamedList>
</SubPage>
