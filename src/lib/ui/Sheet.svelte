<!--
	Sheet: from the bottom up to 719 px, otherwise a centred dialog. The content is created anew on each opening.
	An element with `autofocus` in the content gets the focus, otherwise the close button.
-->
<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { useUiTexts } from './texts.js';
	import Toast from './Toast.svelte';

	interface Props {
		open: boolean;
		title: string;
		/** Overrides variables of the theme for the header, as the value of a `style` attribute. */
		theme?: string;
		children: Snippet;
	}

	let { open = $bindable(), title, theme, children }: Props = $props();

	const t = useUiTexts();

	const titleId = $props.id();
	let dialog: HTMLDialogElement;
	let pressedOutside = false;
	let removed = false;
	onMount(() => () => (removed = true));

	/**
	 * Whoever binds `open` may refuse the closing. On repeated Escape, however, the browser closes the
	 * dialog without letting itself be stopped; then it opens again.
	 */
	async function reopen() {
		await tick();
		if (open && !removed && !dialog.open) dialog.showModal();
	}

	$effect(() => {
		if (!open) return;
		const element = dialog;
		const opener = document.activeElement;
		element.showModal();
		return () => {
			element.close();
			// The browser returns the focus itself, unless the sheet was removed while open.
			if (document.activeElement === document.body && opener instanceof HTMLElement) {
				opener.focus({ preventScroll: true });
			}
		};
	});
</script>

<!-- Keyboard: Escape and the close button. The mouse events are only for the area beside it:
     The content fills the sheet, so `dialog` itself is only hit outside. Both events count, so
     that selecting text right out of the sheet does not close it. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	aria-labelledby={titleId}
	oncancel={(event) => {
		// Escape: change the state right away, because `close` comes only later and would otherwise hit a
		// sheet that is already open again. A cancelled file dialog in the content reports `cancel` too.
		if (event.target !== dialog) return;
		event.preventDefault();
		open = false;
	}}
	onclose={(event) => {
		// Still arrives after the sheet has been removed. Then nobody closed it: the page below is
		// already a different one and must not react to a closing.
		if (!removed && !event.currentTarget.open) {
			open = false;
			void reopen();
		}
	}}
	onpointerdown={(event) => (pressedOutside = event.target === dialog)}
	onclick={(event) => {
		if (pressedOutside && event.target === dialog) open = false;
	}}
>
	{#if open}
		<div class="sheet">
			<header class:themed={theme} style={theme}>
				<h2 id={titleId}>{title}</h2>
				<button type="button" aria-label={t.close} onclick={() => (open = false)}>
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
						<path d="M6 6l12 12M18 6L6 18" />
					</svg>
				</button>
			</header>
			<div class="body">{@render children()}</div>
		</div>
		<Toast at="top" />
	{/if}
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: none;
		max-height: 92dvh;
		margin: auto 0 0;
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: var(--r-sheet) var(--r-sheet) 0 0;
		background: var(--bg);
		color: inherit;
	}
	dialog::backdrop {
		background: var(--backdrop);
	}
	dialog[open] {
		animation: rise 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	@keyframes rise {
		from {
			translate: 0 var(--s6);
			opacity: 0;
		}
	}
	.sheet {
		display: flex;
		flex-direction: column;
		max-height: inherit;
	}
	header {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		padding: var(--s3) var(--s3) var(--s2) var(--s4);
	}
	/* A surface of its own: the content starts below it with some space. */
	.themed {
		padding-block: var(--s-row);
		background: var(--bg);
		color: var(--ink);
	}
	.themed + .body {
		padding-top: var(--s-field);
	}
	h2 {
		min-width: 0;
	}
	header button {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		padding: 0;
		border: 0;
		border-radius: var(--r-control);
		background: none;
	}
	header button:focus-visible {
		outline-offset: -3px;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.body {
		min-height: 0;
		overflow-y: auto;
		scrollbar-width: thin;
		overscroll-behavior: contain;
		/* On focus there is room for the label above and a sticky row of buttons below. */
		scroll-padding: var(--s6) 0 calc(var(--control) + var(--s6));
		padding: var(--s1) var(--s4) calc(var(--s5) + env(safe-area-inset-bottom));
	}

	@media (min-width: 720px) {
		dialog {
			width: var(--sheet-width);
			margin: auto;
			border-radius: var(--r-sheet);
		}
		header {
			padding: var(--s4) var(--s4) var(--s2) var(--s5);
		}
		.themed {
			padding-block: var(--s-row);
		}
		.body {
			padding-inline: var(--s5);
			padding-bottom: var(--s5);
		}
	}
</style>
