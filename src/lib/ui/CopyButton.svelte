<!-- Copies a text to the clipboard and reports whether it worked. -->
<script lang="ts">
	import Button from './Button.svelte';
	import { useUiTexts } from './texts.js';
	import { showToast } from './Toast.svelte';

	interface Props {
		value: string;
		label: string;
		/** More precise name of the button for screen readers, when several share the same label. */
		description?: string;
	}

	let { value, label, description }: Props = $props();
	const t = useUiTexts();

	async function copy() {
		try {
			// Without https or without permission there is no clipboard.
			await navigator.clipboard.writeText(value);
			showToast(t.copied);
		} catch {
			showToast(t.copyFailed);
		}
	}
</script>

<Button aria-label={description} onclick={copy}>{label}</Button>
