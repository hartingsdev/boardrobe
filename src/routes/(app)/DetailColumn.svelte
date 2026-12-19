<!-- Was hier drin steht, erscheint in der rechten Spalte des Rahmens (ab 1100 px), solange die Seite offen ist. -->
<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import { getDetailSlot } from './detail.svelte.js';

	let { children }: { children: Snippet } = $props();

	// Schon beim Aufbau, damit der Server die Spalte mitliefert.
	const release = getDetailSlot().fill(untrack(() => children));
	onMount(() => release);
</script>
