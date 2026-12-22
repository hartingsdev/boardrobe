<!--
	Short message: `showToast('Saved')`. With `icon` (path of a filled drawing on 24 x 24) that drawing is in front
	of it and hops once, for something worth being happy about. An open dialog mutes and covers everything outside it, so the
	frame and every open sheet each have an outlet. Only that of the topmost dialog is shown, without a
	dialog that of the frame. Above a sheet the message is at the top of the window (`top`), so that it
	never covers the buttons at its bottom, otherwise at the bottom.

	It goes by itself, but not while somebody points at it or has the focus in it. `showProblem('That failed')` stays
	until it is dismissed or the next message comes: people have to do something about it. If there is a place for it next
	to the button that was pressed, `Problem` is better.
-->
<script module lang="ts">
	const DURATION = 5000;

	let message = $state.raw<{ id: number; text: string; icon?: string } | null>(null);
	let outlets = $state.raw<object[]>([]);
	/** The message that was read out, and the outlet that did, as long as it has not moved on to another one. */
	let spoken = $state.raw<{ id: number; outlet: object | null } | null>(null);
	let lastId = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	export function showToast(text: string, icon?: string): void {
		show(text, icon);
		if (message) timer = setTimeout(expire, DURATION);
	}

	export const showProblem = (text: string): void => show(text);

	function show(text: string, icon?: string) {
		// On the server all requests would share this message.
		if (typeof document === 'undefined') return;
		clearTimeout(timer);
		message = { id: ++lastId, text, icon };
	}

	/**
	 * A mouse has moved over the message. If it only appeared below a mouse at rest, for example on the button pressed
	 * for it, nobody is pointing at it.
	 */
	let pointed = false;

	function expire() {
		if (pointed || document.querySelector('.toast:focus-within')) timer = setTimeout(expire, 1000);
		else dismiss();
	}

	function dismiss() {
		clearTimeout(timer);
		message = null;
	}
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { focusIfLost } from './focus.js';
	import { useUiTexts } from './texts.js';

	/** `bottom` sits above the bottom bar, `edge` at the bottom edge of a window without a bar. */
	let { at = 'bottom' }: { at?: 'bottom' | 'edge' | 'top' } = $props();
	const t = useUiTexts();

	let place: HTMLElement;
	const self = {};
	const shown = $derived(outlets.at(-1) === self ? message : null);
	/** When a sheet opens or closes, the message moves on and should not be announced again, there or back here. */
	const repeated = $derived(
		shown !== null && spoken !== null && spoken.id === shown.id && spoken.outlet !== self
	);

	$effect(() => {
		if (!shown) return;
		if (spoken?.id !== shown.id) spoken = { id: shown.id, outlet: self };
		else if (spoken.outlet && spoken.outlet !== self) spoken = { id: shown.id, outlet: null };
	});

	/** Where the focus came from. */
	let origin: EventTarget | null = null;
	async function close() {
		const focused = place.contains(document.activeElement);
		dismiss();
		await tick();
		if (focused) focusIfLost(origin instanceof Element ? origin : null);
	}

	onMount(() => {
		// When a page with an open dialog loads, the dialog's outlet reports before that of the frame.
		outlets = place.closest('dialog') ? [...outlets, self] : [self, ...outlets];
		return () => {
			pointed = false;
			outlets = outlets.filter((outlet) => outlet !== self);
		};
	});
</script>

<div class={['place', at]} bind:this={place}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="toast"
		onpointermove={({ pointerType }) => (pointed = pointerType === 'mouse')}
		onpointerleave={() => (pointed = false)}
		onfocusin={({ relatedTarget }) => {
			if (!(relatedTarget instanceof Node && place.contains(relatedTarget))) origin = relatedTarget;
		}}
	>
		{#if shown?.icon}
			{#key shown.id}<svg class="hop" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d={shown.icon} /></svg>{/key}
		{/if}
		<div role="status">
			{#if shown && !repeated}
				{#key shown.id}<p>{shown.text}</p>{/key}
			{/if}
		</div>
		{#if shown}
			{#if repeated}<p>{shown.text}</p>{/if}
			<button type="button" aria-label={t.dismissMessage} onclick={close}>
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</button>
		{/if}
	</div>
</div>

<style>
	.place {
		position: fixed;
		inset: auto var(--s4) calc(var(--nav-height) + var(--s5) + env(safe-area-inset-bottom));
		z-index: 3;
		display: grid;
		justify-items: center;
		pointer-events: none;
	}
	.edge {
		bottom: calc(var(--s5) + env(safe-area-inset-bottom));
	}
	.top {
		top: calc(var(--s2) + env(safe-area-inset-top));
		bottom: auto;
	}
	.toast {
		display: flex;
		align-items: center;
		max-width: 100%;
		border-radius: var(--r-control);
		background: var(--ink);
		color: var(--bg);
		font-weight: 600;
		pointer-events: auto;
	}
	p {
		padding: var(--s3) 0 var(--s3) var(--s5);
	}
	.hop {
		flex: none;
		margin-left: var(--s4);
	}
	.toast:has(.hop) p {
		padding-left: var(--s2);
	}
	button {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		padding: 0;
		border: 0;
		background: none;
	}
	button:focus-visible {
		outline-color: currentColor;
		outline-offset: -4px;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.hop path {
		fill: currentColor;
		stroke: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.hop {
			animation: hop 0.55s 0.12s;
		}
		@keyframes hop {
			15% {
				scale: 1.12 0.82;
			}
			50% {
				translate: 0 -15px;
				scale: 0.95 1.08;
				rotate: 7deg;
			}
			82% {
				scale: 1.1 0.86;
			}
		}
	}

	@media (min-width: 720px) {
		.bottom {
			bottom: var(--s5);
		}
	}
</style>
