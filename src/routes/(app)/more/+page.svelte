<script lang="ts">
	import { clearDrafts, tabStorage } from '#lib/games/drafts.js';
	import { gamesText } from '#lib/games/format.js';
	import type { PageProps } from './$types';
	import { appName } from '../../nav.js';

	let { data }: PageProps = $props();

	/** At most four names, the page itself lists all of them. */
	const people = $derived.by(() => {
		const { players } = data;
		if (players.length <= 4) return players.join(', ');
		return `${players.slice(0, 3).join(', ')} and ${players.length - 3} more`;
	});
	const entries = $derived([
		{ href: '/games/new', label: 'Add game', text: 'Title and location are enough' },
		{
			href: '/more/locations',
			label: 'Locations',
			text: data.main ? `${data.main} is the main location` : 'No location yet'
		},
		{
			href: '/more/categories',
			label: 'Categories',
			text: data.categories === 0 ? 'None' : data.categories === 1 ? '1 category' : `${data.categories} categories`
		},
		{
			href: '/more/tags',
			label: 'Tags',
			text: data.tags === 0 ? 'None' : data.tags === 1 ? '1 tag' : `${data.tags} tags`
		},
		{ href: '/more/players', label: 'Players', text: people || 'Nobody added yet' },
		{
			href: '/more/archive',
			label: 'Archived games',
			text: data.archived === 0 ? 'None' : gamesText(data.archived)
		},
		{ href: '/more/access', label: 'Access for AI and API', text: 'Lets your AI add games' },
		{ href: '/more/export', label: 'Export data', text: 'Your data as a JSON file' }
	]);
</script>

<svelte:head><title>More – {appName}</title></svelte:head>

<div class="page-head"><h1>More</h1></div>
<ul>
	{#each entries as { href, label, text } (href)}
		<li>
			<a {href}>
				<b>{label}</b>
				<small>{text}</small>
			</a>
		</li>
	{/each}
	<li>
		<form method="POST" action="/auth/logout" onsubmit={() => clearDrafts(tabStorage())}>
			<button><b>Sign out</b></button>
		</form>
	</li>
</ul>

<style>
	ul {
		max-width: 35rem;
		padding: 0;
		list-style: none;
	}
	li {
		border-bottom: 1px solid var(--line);
	}
	a,
	button {
		display: grid;
		align-content: center;
		width: 100%;
		min-height: 66px;
		padding: 9px 0;
		border: 0;
		border-radius: var(--r-image);
		background: none;
		color: inherit;
		text-align: left;
		text-decoration: none;
	}
	b {
		font-size: 1.125rem;
	}
	small {
		color: var(--muted);
		font-size: var(--text-small);
		overflow-wrap: anywhere;
	}
	@media (hover: hover) {
		:is(a, button):hover b {
			text-decoration: underline;
		}
	}
</style>
