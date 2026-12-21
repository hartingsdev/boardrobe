<script lang="ts">
	import { clearDrafts, tabStorage } from '#lib/games/drafts.js';
	import { gamesText } from '#lib/games/format.js';
	import { PALETTES } from '#lib/games/poster.js';
	import PageBar from '#lib/ui/PageBar.svelte';
	import type { PageProps } from './$types';
	import { appName, areaName } from '../../nav.js';

	let { data }: PageProps = $props();

	const id = $props.id();

	/** At most four names, the page itself lists all of them. */
	const some = (names: string[]) =>
		names.length <= 4 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;

	const places = $derived(
		data.locations.length ? `${some(data.locations)}: ${gamesText(data.shelved)}` : 'No place yet'
	);

	interface Entry {
		href: string;
		label: string;
		text: string;
		/** Path of a line icon on 24 x 24. */
		icon: string;
		/** Number of the poster palette whose sky colour is behind the icon. */
		palette: number;
	}
	const groups = $derived<{ title: string; entries: Entry[] }[]>([
		{
			title: 'Your shelf',
			entries: [
				{
					href: '/more/locations',
					label: 'Where your games are',
					text: places,
					icon: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM10 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0z',
					palette: 1
				},
				{
					href: '/more/categories',
					label: 'Categories',
					text: some(data.categories) || 'None yet',
					icon: 'M4 5.5a1.5 1.5 0 0 1 1.5-1.5H12l8 8-8 8-8-8zM8 8h.01',
					palette: 2
				},
				{
					href: '/more/tags',
					label: 'Tags',
					text: some(data.tags) || 'None yet',
					icon: 'M9 4L7 20M17 4l-2 16M4 9h16M3.5 15h16',
					palette: 7
				},
				{
					href: '/more/archive',
					label: 'Archive',
					text: data.archived ? `${gamesText(data.archived)} no longer on your shelf` : 'Games that left your shelf',
					icon: 'M3.5 5h17v4h-17zM5 9v11h14V9M10 13h4',
					palette: 8
				}
			]
		},
		{
			title: 'Who you play with',
			entries: [
				{
					href: '/more/players',
					label: 'People',
					text: some(data.players) || 'Nobody added yet',
					icon: 'M5.5 7.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.2a3.5 3.5 0 0 1 0 6.6M18 14.2c2.5.8 3.5 3 3.5 5.800',
					palette: 6
				}
			]
		},
		{
			title: 'Your account',
			entries: [
				{
					href: '/more/access',
					label: 'Connect agent',
					text: 'Add games from a photo or by chatting',
					icon: 'M4 5h16v11H10l-5 4v-4H4z',
					palette: 3
				},
				{
					href: '/more/export',
					label: 'Save a copy',
					text: 'Download everything you entered',
					icon: 'M12 4v11M7 11l5 5 5-5M5 20h14',
					palette: 5
				},
				{
					href: '/more/about',
					label: 'About and licences',
					text: 'Source code and the software it uses',
					icon: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0zM12 8h.01M11 12h1v5h1',
					palette: 4
				}
			]
		}
	]);
</script>

<svelte:head><title>{areaName} – {appName}</title></svelte:head>

{#snippet drawing(path: string)}
	<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={path} /></svg>
{/snippet}

<PageBar title={areaName} />
<div class="groups">
	{#each groups as { title, entries }, index (title)}
		<section aria-labelledby="{id}-{index}">
			<h2 id="{id}-{index}">{title}</h2>
			<ul>
				{#each entries as { href, label, text, icon, palette } (href)}
					<li>
						<a class="gives wide" {href}>
							<span class="icon" style:background={PALETTES[palette - 1].sky} style:color={PALETTES[palette - 1].ink}>{@render drawing(icon)}</span>
							<span class="words">
								<b>{label}</b>
								<small>{text}</small>
							</span>
							{@render drawing('M9 6l6 6-6 6')}
						</a>
					</li>
				{/each}
				{#if index === groups.length - 1}
					<li>
						<form method="POST" action="/auth/logout" onsubmit={() => clearDrafts(tabStorage())}>
							<button class="gives wide">
								<span class="icon plain">{@render drawing('M14 4H5v16h9M10 12h11M17 8l4 4-4 4')}</span>
								<span class="words"><b>Sign out</b></span>
							</button>
						</form>
					</li>
				{/if}
			</ul>
		</section>
	{/each}
	<p>{appName} {data.version}</p>
</div>

<style>
	.groups {
		display: grid;
		gap: var(--s5);
		max-width: 35rem;
	}
	h2 {
		margin: 0 var(--s1) var(--s2);
		color: var(--muted);
		font-family: inherit;
		font-size: var(--text-small);
		font-weight: 650;
		letter-spacing: normal;
	}
	p {
		margin: 0 var(--s1);
		color: var(--muted);
		font-size: var(--text-small);
	}
	ul {
		padding: 0;
		overflow: hidden;
		border-radius: var(--r-sheet);
		background: var(--surface);
		list-style: none;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	a,
	button {
		display: flex;
		align-items: center;
		gap: var(--s-row);
		width: 100%;
		min-height: 66px;
		padding: var(--s2) var(--s3);
		border: 0;
		border-radius: var(--r-sheet);
		background: none;
		text-align: left;
		text-decoration: none;
	}
	:is(a, button):focus-visible {
		outline-offset: -4px;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 42px;
		height: 42px;
		border-radius: 11px;
	}
	.plain {
		border: 1px solid var(--line-control);
	}
	.words {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	svg {
		flex: none;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	b,
	small {
		display: block;
	}
	b {
		font-size: var(--text-strong);
	}
	small {
		color: var(--muted);
		font-size: var(--text-small);
		line-height: 1.35;
	}
	@media (hover: hover) {
		:is(a, button):hover b {
			text-decoration: underline;
		}
	}
</style>
