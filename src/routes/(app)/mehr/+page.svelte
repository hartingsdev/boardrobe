<script lang="ts">
	import { clearDrafts, tabStorage } from '#lib/games/drafts.js';

	const entries = [
		{ href: '/spiele/neu', label: 'Spiel hinzufügen' },
		{ href: '/mehr/standorte', label: 'Standorte' },
		{ href: '/mehr/mitspieler', label: 'Mitspieler' },
		{ href: '/mehr/archiv', label: 'Archivierte Spiele' },
		{ href: '/mehr/zugaenge', label: 'Zugänge für KI und API' },
		{ href: '/mehr/export', label: 'Daten exportieren' }
	];
</script>

<svelte:head><title>Mehr – Brettspiele</title></svelte:head>

<div class="page-head"><h1>Mehr</h1></div>
<ul>
	{#each entries as { href, label } (href)}
		<li><a {href}>{label}</a></li>
	{/each}
	<li>
		<form method="POST" action="/auth/logout" onsubmit={() => clearDrafts(tabStorage())}>
			<button>Abmelden</button>
		</form>
	</li>
</ul>

<style>
	ul {
		display: grid;
		gap: var(--s2);
		max-width: 36rem;
		padding: 0;
		list-style: none;
	}
	a,
	button {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: var(--control);
		padding: var(--s1) var(--s4);
		border: 1.5px solid var(--line-button);
		border-radius: var(--r-control);
		background: var(--surface);
		color: var(--ink);
		font-weight: 650;
		text-decoration: none;
	}
</style>
