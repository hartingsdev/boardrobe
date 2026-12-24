<!--
	Frame of the app: navigation at the bottom with icon and text up to 719 px, from 720 px at the top with the name
	of the app on the left and the sections on the right.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Dot from './Dot.svelte';
	import { useUiTexts } from './texts.js';
	import Toast from './Toast.svelte';

	interface Props {
		/** Name of the app, shown at the top left from 720 px. */
		title: string;
		/** Sections; `icon` is the path of a line icon on 24 x 24, `dot` says what a dot there means. */
		nav: { href: string; label: string; icon: string; dot?: string }[];
		/** Path of the current page; marks the entry it belongs to. */
		current: string;
		children: Snippet;
		/** A full page covers everything, and no dialog makes the frame inert yet. */
		covered?: boolean;
	}

	let { title, nav, current, children, covered = false }: Props = $props();

	const t = useUiTexts();

	const isActive = (href: string) => current === href || current.startsWith(`${href}/`);
	const active = $derived(nav.findIndex(({ href }) => isActive(href)));
</script>

<a class="skip" href="#content" inert={covered}>{t.skipToContent}</a>
<nav id="sections" aria-label={t.sections} inert={covered}>
	<div class="brand">{title}</div>
	{#if active >= 0}<span class="mark" style:--at={active} style:--of={nav.length}></span>{/if}
	{#each nav as { href, label, icon, dot } (href)}
		<a {href} aria-current={isActive(href) ? 'page' : undefined}>
			<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={icon} /></svg>
			{label}
			{#if dot}<span class="dot"><Dot label={dot} /></span>{/if}
		</a>
	{/each}
</nav>
<main id="content" tabindex="-1">{@render children()}</main>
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
		max-width: var(--page-width);
		min-width: 0;
		margin: 0 auto;
		padding: calc(var(--s3) + env(safe-area-inset-top))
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
		padding: 0 calc(var(--s2) + env(safe-area-inset-right)) env(safe-area-inset-bottom)
			calc(var(--s2) + env(safe-area-inset-left));
		border-top: 1px solid var(--line);
		background: var(--bg);
	}
	nav a {
		position: relative;
		display: grid;
		flex: 1;
		place-content: center;
		place-items: center;
		gap: 1px;
		min-width: 0;
		min-height: var(--nav-height);
		color: var(--muted);
		font-size: var(--text-tiny);
		font-weight: 600;
		text-decoration: none;
	}
	nav a:focus-visible {
		outline-offset: -4px;
	}
	svg {
		position: relative;
		box-sizing: content-box;
		padding: 3px var(--s4);
		border-radius: var(--r-control);
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	nav a[aria-current] {
		color: var(--ink);
	}
	nav a[aria-current] svg {
		color: var(--on-brand);
	}
	/* At the corner of the icon, with a ring that sets it apart from the mark behind the current one. */
	.dot {
		position: absolute;
		top: 6px;
		left: calc(50% + 10px);
		border: 2px solid var(--bg);
		border-radius: 50%;
		background: var(--bg);
		color: var(--danger);
	}
	/* Behind the icon of the current section; one for all, so that it can glide to the next. */
	.mark {
		--edge: calc(var(--s2) + env(safe-area-inset-left));
		position: absolute;
		top: 6px;
		left: var(--edge);
		display: grid;
		justify-items: center;
		width: calc((100% - var(--edge) - var(--s2) - env(safe-area-inset-right)) / var(--of));
		translate: calc(100% * var(--at)) 0;
		pointer-events: none;
		transition: translate 0.26s cubic-bezier(0.3, 1.15, 0.5, 1);
	}
	.mark::before {
		content: '';
		width: 56px;
		height: 30px;
		border-radius: var(--r-control);
		background: var(--brand);
	}
	.brand {
		display: none;
	}

	@media (max-width: 719px) {
		/* Whatever is reached by keyboard should not end up behind the bar. */
		:global(html) {
			scroll-padding-bottom: calc(var(--nav-height) + var(--s5) + env(safe-area-inset-bottom));
		}
	}

	@media (min-width: 720px) {
		:global(html) {
			scroll-padding-top: calc(var(--nav-height) + var(--s4));
		}
		main {
			padding: var(--s3) calc(var(--gutter) + env(safe-area-inset-right)) var(--s6)
				calc(var(--gutter) + env(safe-area-inset-left));
		}
		nav {
			position: sticky;
			inset: 0 0 auto;
			align-items: center;
			gap: var(--s1);
			max-width: var(--page-width);
			min-height: calc(var(--nav-height) + var(--s1));
			margin: 0 auto var(--s3);
			padding: env(safe-area-inset-top) calc(var(--gutter) + env(safe-area-inset-right)) 0
				calc(var(--gutter) + env(safe-area-inset-left));
			border: 0;
			/* Reaches from edge to edge, although its content keeps to the width of the page. */
			background: var(--bar);
			color: var(--on-bar);
			box-shadow: 0 0 0 100vmax var(--bar);
			clip-path: inset(0 -100vmax);
		}
		nav a {
			display: flex;
			flex: none;
			align-items: center;
			min-height: var(--tap);
			padding: 0 var(--s4);
			border-radius: var(--r-control);
			color: var(--bar-muted);
			font-size: var(--text);
		}
		nav a:focus-visible {
			outline-color: var(--on-bar);
			outline-offset: 2px;
		}
		nav a[aria-current] {
			background: var(--brand);
			color: var(--on-brand);
		}
		svg,
		.mark {
			display: none;
		}
		.dot {
			position: static;
			margin-left: var(--s1);
			border: 0;
			background: none;
			color: var(--on-bar);
		}
		.brand {
			display: block;
			margin-right: auto;
			font-family: var(--font-display);
			font-size: var(--text-brand);
			font-weight: var(--display-weight);
			letter-spacing: -0.005em;
		}
	}

	@media (forced-colors: active) {
		nav a[aria-current] {
			text-decoration: underline;
		}
		/* The surface behind it is gone, and with it the contrast. */
		nav a[aria-current] svg {
			color: LinkText;
		}
	}
</style>
