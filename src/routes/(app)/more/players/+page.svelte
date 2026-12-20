<script lang="ts">
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="Who you play with">
	<p>The people at your table. You can also add new names directly when logging a play.</p>
	<NamedList
		items={data.players}
		noun="player"
		empty={{
			title: 'Nobody added yet',
			text: 'Everyone listed here can be picked for a play with a single tap.',
			motif: 'agents'
		}}
	/>
</SubPage>
