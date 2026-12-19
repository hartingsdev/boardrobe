<!--
	Short message: `showToast('Saved')`. An open dialog mutes and covers everything outside it, so the
	frame and every open sheet each have an outlet. Only that of the topmost dialog is shown, without a
	dialog that of the frame. Above a sheet the message is at the top of the window (`top`), so that it
	never covers the buttons at its bottom, otherwise at the bottom.
-->
<script module lang="ts">
	const DURATION = 5000;

	let message = $state.raw<{ id: number; text: string } | null>(null);
	let outlets = $state.raw<object[]>([]);
	/** Which outlet first showed which message and thereby had it read out. */
	let spoken = $state.raw<{ id: number; outlet: object } | null>(null);
	let lastId = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	export function showToast(text: string): void {
		// On the server all requests would share this message.
		if (typeof document === 'undefined') return;
		message = { id: ++lastId, text };
		clearTimeout(timer);
		timer = setTimeout(dismiss, DURATION);
	}

	function dismiss() {
		clearTimeout(timer);
		message = null;
	}
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	/** `bottom` sits above the bottom bar, `edge` at the bottom edge of a window without a bar. */
	let { at = 'bottom' }: { at?: 'bottom' | 'edge' | 'top' } = $props();

	let place: HTMLElement;
	const self = {};
	const shown = $derived(outlets.at(-1) === self ? message : null);
	/** When a sheet closes, the message moves on and should not be announced again. */
	const repeated = $derived(
		shown !== null && spoken !== null && spoken.id === shown.id && spoken.outlet !== self
	);

	$effect(() => {
		if (shown && spoken?.id !== shown.id) spoken = { id: shown.id, outlet: self };
	});

	onMount(() => {
		// When a page with an open dialog loads, the dialog's outlet reports before that of the frame.
		outlets = place.closest('dialog') ? [...outlets, self] : [self, ...outlets];
		return () => {
			outlets = outlets.filter((outlet) => outlet !== self);
		};
	});
</script>

<div class={['place', at]} bind:this={place}>
	<div class="toast">
		<div role="status">
			{#if shown && !repeated}
				{#key shown.id}<p>{shown.text}</p>{/key}
			{/if}
		</div>
		{#if shown}
			{#if repeated}<p>{shown.text}</p>{/if}
			<button type="button" aria-label="Dismiss message" onclick={dismiss}>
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

	@media (min-width: 720px) {
		.bottom {
			bottom: var(--s5);
		}
	}
</style>
