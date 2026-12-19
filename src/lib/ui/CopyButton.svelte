<!-- Copies a text to the clipboard and reports whether it worked. -->
<script lang="ts">
	import Button from './Button.svelte';
	import { showToast } from './Toast.svelte';

	let { value, label }: { value: string; label: string } = $props();

	async function copy() {
		try {
			// Without https or without permission there is no clipboard.
			await navigator.clipboard.writeText(value);
			showToast('Copied.');
		} catch {
			showToast('Copying didn’t work. Select the text and copy it yourself.');
		}
	}
</script>

<Button onclick={copy}>{label}</Button>
