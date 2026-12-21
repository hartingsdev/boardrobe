<script lang="ts">
	import { LICENSE_NAME, SOURCE_URL } from '#lib/about.js';
	import licenses from '#lib/licenses.json';
	import { appName } from '../../../nav.js';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="About and licences">
	<p>{appName} {data.version}</p>
	<p>
		{appName} is free software under the {LICENSE_NAME}. Anybody may use and change it; whoever passes it on, or lets
		others use it over a network, has to offer the source of their version under the same licence.
	</p>
	<p><a href={SOURCE_URL}>Source code and licence text</a></p>

	<section aria-labelledby="packages">
		<h2 id="packages">Software it uses</h2>
		<p>
			{appName} is built with the open source packages below. Each keeps its own licence and copyright notice. The
			fonts are under the SIL Open Font License.
		</p>
		<details>
			<summary>{licenses.length} packages</summary>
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
