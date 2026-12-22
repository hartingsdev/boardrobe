<!-- Copies a text to the clipboard and reports whether it worked. -->
<script lang="ts">
	import Button from './Button.svelte';
	import { useUiTexts } from './texts.js';
	import { showProblem, showToast } from './Toast.svelte';

	let { value, label }: { value: string; label: string } = $props();
	const t = useUiTexts();

	async function copy() {
		try {
			// Without https or without permission there is no clipboard.
			await navigator.clipboard.writeText(value);
			showToast(t.copied);
		} catch {
			showProblem(t.copyFailed);
		}
	}
</script>

<Button onclick={copy}>{label}</Button>
