<script lang="ts">
	import { useTexts } from '#lib/texts/context.js';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	const t = useTexts();

	let { data }: PageProps = $props();
</script>

<SubPage title={t.whatsNew.title}>
	{#each Object.entries(data.notes) as [version, notes], index (version)}
		<section aria-labelledby="version-{index}">
			<h2 id="version-{index}">{t.whatsNew.version(version)}</h2>
			<ul>
				{#each notes as note (note)}<li>{note}</li>{/each}
			</ul>
		</section>
	{/each}
</SubPage>

<style>
	h2 {
		margin: 0 var(--s1) var(--s2);
		color: var(--muted);
		font-family: inherit;
		font-size: var(--text-small);
		font-weight: 650;
		letter-spacing: normal;
	}
	ul {
		display: grid;
		gap: var(--s3);
		margin: 0;
		padding: var(--s4) var(--s4) var(--s4) calc(var(--s4) + var(--s5));
		border-radius: var(--r-sheet);
		background: var(--surface);
	}
</style>
