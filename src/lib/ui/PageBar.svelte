<!--
	Title bar of a page: heading, optionally the way back, an action and a row below (a search field, for example).
	Below 720 px it is set apart from the content and stays at the top while scrolling. From 720 px the navigation
	is the fixed bar, and this is an ordinary head of the page.

	Belongs at the very start of `AppShell`'s content, because it covers the margin there.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useUiTexts } from './texts.js';

	interface Props {
		title: string;
		/** Page above this one; `label` says where the arrow leads. */
		back?: { href: string; label: string };
		action?: Snippet;
		below?: Snippet;
		/** The heading, for whoever wants to move the focus there. */
		heading?: HTMLElement;
	}

	let { title, back, action, below, heading = $bindable() }: Props = $props();

	const t = useUiTexts();
</script>

<header class="page-bar" class:tall={below}>
	<div class="line">
		{#if back}
			<a href={back.href} aria-label={t.backTo(back.label)}>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
			</a>
		{/if}
		<h1 tabindex="-1" bind:this={heading}>{title}</h1>
		{@render action?.()}
	</div>
	{#if below}<div class="below">{@render below()}</div>{/if}
</header>

<style>
	.line {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		min-height: var(--control);
	}
	h1 {
		flex: 1;
		min-width: 0;
		outline-offset: 2px;
	}
	a {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		margin-left: calc(-1 * var(--s3));
		border-radius: 50%;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	@media (max-width: 719px) {
		header {
			/* For everything inside, buttons and fields included. */
			--bg: var(--bar);
			--ink: var(--on-bar);
			--muted: var(--bar-muted);
			--surface: var(--bar-field);
			--line-control: var(--bar-line);
			--action: var(--on-bar);
			--on-action: var(--bar);
			position: sticky;
			top: 0;
			z-index: 2;
			margin: calc(-1 * (var(--s3) + env(safe-area-inset-top))) calc(-1 * (var(--s4) + env(safe-area-inset-right)))
				var(--s4) calc(-1 * (var(--s4) + env(safe-area-inset-left)));
			padding: calc(var(--s1) + env(safe-area-inset-top)) calc(var(--s4) + env(safe-area-inset-right)) var(--s1)
				calc(var(--s4) + env(safe-area-inset-left));
			background: var(--bar);
			color: var(--on-bar);
			color-scheme: dark;
		}
		h1 {
			font-size: var(--text-brand);
		}
		.below {
			padding-bottom: var(--s2);
		}
		.below :global(input) {
			background: var(--surface);
		}
		/* Whatever gets the focus or is jumped to should not end up behind the bar. */
		:global(html:has(.page-bar)) {
			scroll-padding-top: calc(var(--bar-height) + var(--s3) + env(safe-area-inset-top));
		}
		:global(html:has(.page-bar.tall)) {
			scroll-padding-top: calc(var(--bar-height) + var(--control) + var(--s5) + env(safe-area-inset-top));
		}
	}

	@media (min-width: 720px) {
		header {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--s2) var(--s5);
			margin-bottom: var(--s4);
		}
		.line {
			flex: 1 1 auto;
		}
		.below {
			flex: 0 1 22rem;
		}
		/* With a row at the side, the action belongs to the heading and not to that row. */
		.tall h1 {
			flex: 0 1 auto;
		}
	}
</style>
