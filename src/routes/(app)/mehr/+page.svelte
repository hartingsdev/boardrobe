<script lang="ts">
	import { clearDrafts, tabStorage } from '#lib/games/drafts.js';
	import type { PageProps } from './$types';
	import { appName } from '../../nav.js';

	let { data }: PageProps = $props();

	/** Höchstens vier Namen, die Seite selbst nennt alle. */
	const people = $derived.by(() => {
		const { players } = data;
		if (players.length <= 4) return players.join(', ');
		return `${players.slice(0, 3).join(', ')} und ${players.length - 3} weitere`;
	});
	const entries = $derived([
		{ href: '/spiele/neu', label: 'Spiel hinzufügen', text: 'Titel und Standort genügen' },
		{
			href: '/mehr/standorte',
			label: 'Standorte',
			text: data.main ? `${data.main} ist der Hauptstandort` : 'Noch kein Standort'
		},
		{ href: '/mehr/mitspieler', label: 'Mitspieler', text: people || 'Noch niemand eingetragen' },
		{
			href: '/mehr/archiv',
			label: 'Archivierte Spiele',
			text: data.archived === 0 ? 'Keine' : data.archived === 1 ? '1 Spiel' : `${data.archived} Spiele`
		},
		{ href: '/mehr/zugaenge', label: 'Zugänge für KI und API', text: 'Damit trägt deine KI Spiele ein' },
		{ href: '/mehr/export', label: 'Daten exportieren', text: 'Deine Angaben als JSON-Datei' }
	]);
</script>

<svelte:head><title>Mehr – {appName}</title></svelte:head>

<div class="page-head"><h1>Mehr</h1></div>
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
			<button><b>Abmelden</b></button>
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
