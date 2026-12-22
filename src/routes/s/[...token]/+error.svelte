<!-- A link that does not work, whatever the reason: the page must not tell a wrong one from an expired or deleted one. -->
<script lang="ts">
	import { page } from '$app/state';
	import { samplePoster } from '#lib/games/poster.js';
	import Poster from '#lib/games/Poster.svelte';
	import { useTexts } from '#lib/texts/context.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Frame from './Frame.svelte';

	const t = useTexts();

	const missing = $derived(page.status === 404);
	const title = $derived(missing ? t.shared.unavailable : t.common.errorTitle);
</script>

<Frame {title}>
	<EmptyState page {title} text={missing ? (page.error?.message ?? '') : t.common.unexpectedText}>
		{#snippet picture()}<Poster game={samplePoster(missing ? 'moon' : 'cauldron')} />{/snippet}
	</EmptyState>
</Frame>
