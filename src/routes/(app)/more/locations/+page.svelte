<script lang="ts">
	import { enhance } from '$app/forms';
	import { gamesText } from '#lib/games/format.js';
	import Button from '#lib/ui/Button.svelte';
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="Where your games are">
	<p>Places where your games are kept. Games outside the main location show their place below the poster.</p>
	<NamedList
		items={data.locations}
		noun="location"
		empty={{
			title: 'No location yet',
			text: 'Start with the place where most of your games are kept, for example “Home”.',
			motif: 'castle'
		}}
		facts={({ isMain, gameCount }) =>
			`${isMain ? 'Main location, ' : ''}${gamesText(gameCount)}`}
	>
		{#snippet extra(location, finish, sender)}
			{#if !location.isMain}
				<form
					method="POST"
					action="?/main"
					use:enhance={sender.send(() => finish(`“${location.name}” is now the main location.`))}
				>
					<input type="hidden" name="id" value={location.id} />
					<Button type="submit" disabled={sender.busy}>Make main location</Button>
				</form>
			{/if}
		{/snippet}
	</NamedList>
</SubPage>
