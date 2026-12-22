<!-- A page inside the root layout, as SvelteKit renders it on the server. -->
<script lang="ts">
	import type { Texts } from '#lib/texts/index.js';
	import ArchivePage from '../../src/routes/(app)/more/archive/+page.svelte';
	import RootLayout from '../../src/routes/+layout.svelte';

	let { texts }: { texts: Texts } = $props();
	const page = { games: [], locations: [] };
</script>

<RootLayout data={{ language: 'en', texts }} params={{}}>
	<ArchivePage data={{ ...page, texts } as never} params={{}} form={null} />
</RootLayout>
