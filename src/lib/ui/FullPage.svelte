<!--
	A full page on top of the page below, which keeps its position. Like the sheet it traps the focus; Escape and
	the close button report `onclose`, and whoever uses it then sets `open`. The server already delivers it open,
	and the close button is a link to `back`: that way both work without JavaScript too.

	`theme` overrides variables of the theme for everything inside, as the value of a `style` attribute.
-->
<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import Toast from './Toast.svelte';

	interface Props {
		open: boolean;
		/** Id of the heading in the content that gives the page its name. */
		labelledby: string;
		/** Address of the page below. */
		back: string;
		onclose: () => void;
		theme?: string;
		children: Snippet;
	}

	let { open, labelledby, back, onclose, theme, children }: Props = $props();

	const id = $props.id();
	const server = typeof document === 'undefined';
	/** Delivered by the server and already visible: then nothing should slide in any more. */
	const served = server || document.getElementById(id) !== null;
	let dialog: HTMLDialogElement;
	let closer = $state<HTMLElement>();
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
	class:enter={!served}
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
			<a class="close" href={back} aria-label="Close" bind:this={closer} onclick={follow}>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</a>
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
	.close {
		position: fixed;
		top: calc(var(--s3) + env(safe-area-inset-top));
		right: calc(var(--s3) + env(safe-area-inset-right));
		z-index: 2;
		display: grid;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		border-radius: 50%;
		background: var(--action);
		color: var(--on-action);
		/* Sets it apart from everything it covers while scrolling, including buttons of the same colour. */
		box-shadow: 0 0 0 3px var(--bg);
	}
	@media (min-width: 720px) {
		/* Clear of the scrollbar. */
		.close {
			top: var(--s5);
			right: var(--s5);
		}
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
</style>
