<script lang="ts">
	import LabelPage from '../LabelPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<LabelPage
	items={data.items}
	title="Categories"
	noun="category"
	intro="What kind of games you have, in broad terms. You can also create new ones directly while filling in a game."
	empty={{ title: 'No category yet', text: 'Start with a kind of game you often look for, for example “Family”.', motif: 'gem' }}
/>
