<!-- Kopiert einen Text in die Zwischenablage und meldet, ob es ging. -->
<script lang="ts">
	import Button from './Button.svelte';
	import { showToast } from './Toast.svelte';

	let { value, label }: { value: string; label: string } = $props();

	async function copy() {
		try {
			// Ohne https oder ohne Erlaubnis gibt es die Zwischenablage nicht.
			await navigator.clipboard.writeText(value);
			showToast('Kopiert.');
		} catch {
			showToast('Kopieren ging nicht. Markiere den Text und kopiere ihn selbst.');
		}
	}
</script>

<Button onclick={copy}>{label}</Button>
