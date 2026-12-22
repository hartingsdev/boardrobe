<script lang="ts">
	import LabelPage from '../LabelPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<LabelPage items={data.items} kind="category" motif="gem" />
