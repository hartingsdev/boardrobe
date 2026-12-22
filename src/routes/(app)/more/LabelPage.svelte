<!-- Manages the categories or the tags: rename, merge, delete. The page needs the actions of `label-actions`. -->
<script lang="ts">
	import { useTexts } from '#lib/texts/context.js';
	import type { MotifName } from '#lib/shared/types.js';
	import MergeLabel from './MergeLabel.svelte';
	import NamedList from './NamedList.svelte';
	import SubPage from './SubPage.svelte';

	const t = useTexts();

	interface Props {
		items: { id: number; name: string; gameCount: number }[];
		kind: 'category' | 'tag';
		/** The drawing for an empty list. */
		motif: MotifName;
	}

	let { items, kind, motif }: Props = $props();

	const words = $derived(t.labels[kind]);
</script>

<SubPage title={words.title}>
	<p>{words.intro}</p>
	<NamedList
		{items}
		{words}
		{motif}
		facts={({ gameCount }) => t.count.games(gameCount)}
		games={({ gameCount }) => gameCount}
	>
		{#snippet extra(item, finish, sender)}
			{#if items.length > 1}<MergeLabel {item} {items} {words} {finish} {sender} />{/if}
		{/snippet}
	</NamedList>
</SubPage>
