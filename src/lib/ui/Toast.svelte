<!--
	Kurze Meldung: `showToast('Gespeichert')`. Ein offener Dialog macht alles außerhalb stumm und
	verdeckt es, darum haben der Rahmen und jedes offene Sheet je eine Ausgabe. Es zeigt immer nur
	die des obersten Dialogs, ohne Dialog die des Rahmens. Über einem Blatt steht die Meldung oben im
	Fenster (`top`), damit sie dessen Knöpfe unten nie verdeckt, sonst unten.
-->
<script module lang="ts">
	const DURATION = 5000;

	let message = $state.raw<{ id: number; text: string } | null>(null);
	let outlets = $state.raw<object[]>([]);
	/** Welche Ausgabe welche Meldung zuerst gezeigt hat und damit vorlesen ließ. */
	let spoken = $state.raw<{ id: number; outlet: object } | null>(null);
	let lastId = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	export function showToast(text: string): void {
		// Auf dem Server teilten sich alle Anfragen diese Meldung.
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

	/** `bottom` liegt über der unteren Leiste, `edge` am unteren Rand eines Fensters ohne Leiste. */
	let { at = 'bottom' }: { at?: 'bottom' | 'edge' | 'top' } = $props();

	let place: HTMLElement;
	const self = {};
	const shown = $derived(outlets.at(-1) === self ? message : null);
	/** Beim Schließen eines Blatts wandert die Meldung weiter und soll nicht noch einmal kommen. */
	const repeated = $derived(
		shown !== null && spoken !== null && spoken.id === shown.id && spoken.outlet !== self
	);

	$effect(() => {
		if (shown && spoken?.id !== shown.id) spoken = { id: shown.id, outlet: self };
	});

	onMount(() => {
		// Beim Laden einer Seite mit offenem Dialog meldet sich dessen Ausgabe vor der des Rahmens.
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
			<button type="button" aria-label="Meldung schließen" onclick={dismiss}>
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
