<script lang="ts">
	import { LICENSE_NAME, SOURCE_URL } from '#lib/about.js';
	import licenses from '#lib/licenses.json';
	import { useTexts } from '#lib/texts/context.js';
	import { appName } from '../../../nav.js';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	const t = useTexts();

	let { data }: PageProps = $props();
</script>

<SubPage title={t.about.title}>
	<p>{t.more.version({ app: appName, version: data.version })}</p>
	<p>
		{t.about.licence({ app: appName, licence: LICENSE_NAME })}
	</p>
	<p><a href={SOURCE_URL}>{t.about.source}</a></p>

	<section aria-labelledby="packages">
		<h2 id="packages">{t.about.packages}</h2>
		<p>
			{t.about.packagesText(appName)}
		</p>
		<details>
			<summary>{t.about.packageCount(licenses.length)}</summary>
			<ul>
				{#each licenses as { name, version, license, url } (`${name}@${version}`)}
					<li>
						{#if url}<a href={url}>{name}</a>{:else}{name}{/if}
						{version}, {license}
					</li>
				{/each}
			</ul>
		</details>
	</section>
</SubPage>

<style>
	h2 {
		margin: 0 0 var(--s2);
		font-family: inherit;
		font-size: var(--text-small);
		font-weight: 650;
		letter-spacing: normal;
		color: var(--muted);
	}
	p {
		margin: 0;
	}
	summary {
		display: flex;
		align-items: center;
		min-height: var(--tap);
		cursor: pointer;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: var(--text-small);
	}
	li {
		overflow-wrap: anywhere;
		padding: var(--s1) 0;
	}
	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap);
	}
	li a {
		min-height: 0;
	}
</style>
