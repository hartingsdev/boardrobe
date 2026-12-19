<!--
	Rahmen der App: Navigation bis 719 px unten, ab 720 px links. Ab 1100 px steht `detail`, wenn
	angegeben und nicht leer, als feste Spalte rechts; darunter ist es ausgeblendet.
-->
<script module lang="ts">
	/** Ab hier gibt es die rechte Spalte; muss zur Media Query unten passen. */
	export const WITH_DETAIL = 'min-width: 1100px';
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import Toast from './Toast.svelte';

	interface Props {
		/** Name der App, steht über der linken Leiste. */
		title: string;
		nav: { href: string; label: string }[];
		/** Pfad der aktuellen Seite; markiert den Eintrag, unter dem sie liegt. */
		current: string;
		children: Snippet;
		detail?: Snippet;
		/** Name der rechten Spalte für Vorleseprogramme. */
		detailLabel?: string;
	}

	let { title, nav, current, children, detail, detailLabel = 'Details' }: Props = $props();

	const isActive = (href: string) => current === href || current.startsWith(`${href}/`);
</script>

<a class="skip" href="#inhalt">Zum Inhalt springen</a>
<div class="app">
	<nav aria-label="Bereiche">
		<div class="brand">{title}</div>
		{#each nav as { href, label } (href)}
			<a {href} aria-current={isActive(href) ? 'page' : undefined}>{label}</a>
		{/each}
	</nav>
	<main id="inhalt" tabindex="-1">{@render children()}</main>
	{#if detail}
		<aside aria-label={detailLabel}>{@render detail()}</aside>
	{/if}
</div>
<Toast />

<style>
	.skip {
		position: fixed;
		top: calc(var(--s2) + env(safe-area-inset-top));
		left: calc(var(--s2) + env(safe-area-inset-left));
		z-index: 3;
		padding: var(--s3) var(--s4);
		border-radius: var(--r-control);
		background: var(--action);
		color: var(--on-action);
		font-weight: 650;
	}
	.skip:not(:focus) {
		translate: 0 -300%;
	}

	main {
		min-width: 0;
		padding: calc(var(--s4) + env(safe-area-inset-top))
			calc(var(--s4) + env(safe-area-inset-right))
			calc(var(--nav-height) + var(--s6) + env(safe-area-inset-bottom)) calc(var(--s4) + env(safe-area-inset-left));
	}
	main:focus {
		outline: none;
	}

	nav {
		position: fixed;
		inset: auto 0 0;
		z-index: 2;
		display: flex;
		padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
		border-top: 1px solid var(--line);
		background: var(--surface);
	}
	nav a {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		min-width: 0;
		min-height: var(--nav-height);
		border-top: 3px solid transparent;
		color: var(--muted);
		font-size: 0.8125rem;
		font-weight: 600;
		text-decoration: none;
	}
	nav a:focus-visible {
		outline-offset: -3px;
	}
	nav a[aria-current] {
		border-color: var(--action);
		color: var(--action);
	}
	.brand,
	aside {
		display: none;
	}

	@media (max-width: 719px) {
		/* Was per Tastatur erreicht wird, soll nicht hinter der Leiste liegen. */
		:global(html) {
			scroll-padding-bottom: calc(var(--nav-height) + var(--s5) + env(safe-area-inset-bottom));
		}
	}

	@media (min-width: 720px) {
		.app {
			display: grid;
			grid-template-columns: calc(var(--nav-width) + env(safe-area-inset-left)) minmax(0, 1fr);
		}
		main {
			padding: var(--s5) calc(var(--s5) + env(safe-area-inset-right)) var(--s6) var(--s5);
		}
		nav {
			position: sticky;
			inset: 0 auto auto;
			flex-direction: column;
			height: 100dvh;
			overflow-y: auto;
			padding: var(--s5) 0 var(--s5) env(safe-area-inset-left);
			border: 0;
			border-right: 1px solid var(--line);
		}
		nav a {
			flex: none;
			justify-content: flex-start;
			min-height: var(--control);
			padding: 0 var(--s4) 0 var(--s3);
			border: 0;
			border-left: 4px solid transparent;
			font-size: var(--text);
		}
		.brand {
			display: block;
			padding: 0 var(--s4) var(--s4);
			font-size: var(--text-brand);
			font-weight: 800;
			font-stretch: var(--narrow);
		}
	}

	@media (min-width: 1100px) {
		.app:has(> aside:not(:empty)) {
			grid-template-columns:
				calc(var(--nav-width) + env(safe-area-inset-left)) minmax(0, 1fr)
				calc(var(--detail-width) + env(safe-area-inset-right));
		}
		aside:not(:empty) {
			position: sticky;
			top: 0;
			display: block;
			height: 100dvh;
			overflow-y: auto;
			padding: var(--s5) calc(var(--s5) + env(safe-area-inset-right)) var(--s5) var(--s5);
			border-left: 1px solid var(--line);
			background: var(--surface);
		}
	}
</style>
