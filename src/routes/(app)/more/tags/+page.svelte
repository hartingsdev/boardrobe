<script lang="ts">
	import LabelPage from '../LabelPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<LabelPage
	items={data.items}
	title="Tags"
	noun="tag"
	intro="Whatever else you want to find again, for example how a game works or what it is about. You can also create new ones directly while filling in a game."
	empty={{ title: 'No tag yet', text: 'Start with something several of your games share, for example “Drafting”.', motif: 'tiles' }}
/>
