<!--
	A full page on top of the page below, which keeps its position. Like the sheet it traps the focus; Escape and
	the arrow in the bar report `onclose`, and whoever uses it then sets `open`. The server already delivers it open,
	and the arrow is a link to `back`: that way both work without JavaScript too. The bar stays at the top; it shows
	`title` once the heading in the content has scrolled away.

	`theme` overrides variables of the theme for everything inside, as the value of a `style` attribute.
-->
<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { isMorphing } from './motion.js';
	import { useUiTexts } from './texts.js';
	import Toast from './Toast.svelte';

	interface Props {
		open: boolean;
		/** Id of the heading in the content that gives the page its name. */
		labelledby: string;
		title: string;
		/** Address of the page below. */
		back: string;
		onclose: () => void;
		theme?: string;
		children: Snippet;
	}

	let { open, labelledby, title, back, onclose, theme, children }: Props = $props();

	const t = useUiTexts();

	const id = $props.id();
	const server = typeof document === 'undefined';
	/** Delivered by the server and already visible: then nothing should slide in any more. */
	const served = server || document.getElementById(id) !== null;
	const still = served || isMorphing();
	let dialog: HTMLDialogElement;
	let closer = $state<HTMLElement>();
	let bar = $state<HTMLElement>();
	/** The heading in the content has scrolled behind the bar. */
	let passed = $state(false);
	let removed = false;
	onMount(() => () => (removed = true));

	$effect(() => {
		if (!open) return;
		const element = dialog;
		const root = document.documentElement;
		const opener = document.activeElement;
		// Open from the server only means: visible. Only this way does the dialog make the rest of the page inert.
		element.removeAttribute('open');
		element.showModal();
		// Otherwise the scrolling area would get it.
		untrack(() => closer)?.focus();
		// The strip the page keeps free for its scrollbar now visually belongs here.
		root.style.background = getComputedStyle(element).backgroundColor;
		return () => {
			root.style.background = '';
			element.close();
			// The browser returns the focus itself, unless the page was removed while open.
			if (document.activeElement === document.body && opener instanceof HTMLElement) {
				opener.focus({ preventScroll: true });
			}
		};
	});

	$effect(() => {
		const heading = document.getElementById(labelledby);
		if (!open || !heading || !bar) return;
		const root = dialog.querySelector('.scroll');
		const observer = new IntersectionObserver(
			([entry]) => (passed = !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0)),
			{ root, rootMargin: `-${bar.offsetHeight}px 0px 0px` }
		);
		observer.observe(heading);
		return () => observer.disconnect();
	});

	/**
	 * On repeated Escape the browser closes the dialog without asking. The event still arrives after removal too.
	 * Then nobody closed it: the page below is already a different one, and `onclose` must not navigate on from
	 * there.
	 */
	async function closedByBrowser(event: Event & { currentTarget: HTMLDialogElement }) {
		if (removed || event.currentTarget.open || !open) return;
		onclose();
		await tick();
		if (open && !removed && !dialog.open) dialog.showModal();
	}

	function follow(event: MouseEvent) {
		const plain = event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
		if (!plain) return;
		event.preventDefault();
		onclose();
	}
</script>

<dialog
	{id}
	bind:this={dialog}
	class:enter={!still}
	open={untrack(() => served && open)}
	aria-labelledby={labelledby}
	style={theme}
	oncancel={(event) => {
		// A cancelled file dialog in the content reports `cancel` too.
		if (event.target !== dialog) return;
		event.preventDefault();
		onclose();
	}}
	onclose={closedByBrowser}
>
	{#if open}
		<div class="scroll">
			<div class="bar" class:passed bind:this={bar}>
				<a href={back} data-closes aria-label={t.back} bind:this={closer} onclick={follow}>
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
				</a>
				<!-- Only a reminder for the eye: the heading itself is in the content. -->
				<span aria-hidden="true">{title}</span>
			</div>
			{@render children()}
		</div>
		<Toast at="edge" />
	{/if}
</dialog>

<style>
	dialog {
		position: fixed;
		inset: 0;
		z-index: 4;
		width: 100%;
		max-width: none;
		height: 100dvh;
		max-height: none;
		margin: 0;
		padding: 0;
		overflow: hidden;
		border: 0;
		background: var(--bg);
		color: var(--ink);
	}
	dialog::backdrop {
		background: none;
	}
	.scroll {
		height: 100%;
		overflow: hidden auto;
		scrollbar-width: thin;
		scrollbar-color: color-mix(in srgb, var(--ink) 55%, transparent) transparent;
		overscroll-behavior: contain;
		scroll-padding-top: calc(var(--bar-height) + var(--s3) + env(safe-area-inset-top));
	}
	.enter[open] {
		animation: rise 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	@keyframes rise {
		from {
			translate: 0 var(--s6);
			opacity: 0;
		}
	}
	.bar {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-height: calc(var(--bar-height) + env(safe-area-inset-top));
		padding: env(safe-area-inset-top) calc(var(--s4) + env(safe-area-inset-right)) 0
			calc(var(--s2) + env(safe-area-inset-left));
		border-bottom: 1px solid transparent;
		background: var(--bg);
		transition: border-color 0.2s;
	}
	.bar a {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		border-radius: 50%;
	}
	.bar span {
		overflow: hidden;
		font-family: var(--font-display);
		font-size: var(--text-big);
		line-height: 1.3;
		text-overflow: ellipsis;
		white-space: nowrap;
		visibility: hidden;
		opacity: 0;
		transition:
			opacity 0.2s,
			visibility 0.2s;
	}
	.bar.passed {
		border-color: var(--line);
	}
	.bar.passed span {
		visibility: visible;
		opacity: 1;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
