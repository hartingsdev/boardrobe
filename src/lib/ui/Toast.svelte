<!--
	Kurze Meldung: `showToast('Gespeichert')`. Ein offener Dialog macht alles außerhalb stumm und
	verdeckt es, darum haben der Rahmen und jedes offene Sheet je eine Ausgabe. Es spricht immer nur
	die zuletzt hinzugekommene.
-->
<script module lang="ts">
	const DURATION = 5000;

	let message = $state.raw<{ id: number; text: string } | null>(null);
	let outlets = $state.raw<object[]>([]);
	let lastId = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	export function showToast(text: string): void {
		// Auf dem Server teilten sich alle Anfragen diese Meldung.
		if (typeof document === 'undefined') return;
		message = { id: ++lastId, text };
		clearTimeout(timer);
		timer = setTimeout(() => (message = null), DURATION);
	}
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	const self = {};

	onMount(() => {
		outlets = [...outlets, self];
		return () => {
			outlets = outlets.filter((outlet) => outlet !== self);
		};
	});
</script>

<div role="status">
	{#if message && outlets.at(-1) === self}
		{#key message.id}<p>{message.text}</p>{/key}
	{/if}
</div>

<style>
	div {
		position: fixed;
		inset: auto var(--s4) calc(84px + env(safe-area-inset-bottom));
		z-index: 3;
		display: grid;
		justify-items: center;
		pointer-events: none;
	}
	p {
		max-width: 100%;
		padding: var(--s3) var(--s4);
		border-radius: var(--r-control);
		background: var(--ink);
		color: var(--bg);
	}

	@media (min-width: 720px) {
		div {
			bottom: var(--s5);
		}
	}
</style>
