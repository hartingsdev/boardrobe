<!-- Copies a text to the clipboard and reports whether it worked. -->
<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Button from './Button.svelte';
	import { useUiTexts } from './texts.js';
	import { showToast } from './Toast.svelte';

	interface Props {
		value: string;
		label: string;
		variant?: ComponentProps<typeof Button>['variant'];
		/** After it is on the clipboard. */
		oncopied?: () => void;
	}

	let { value, label, variant, oncopied }: Props = $props();
	const t = useUiTexts();

	async function copy() {
		try {
			// Without https or without permission there is no clipboard.
			await navigator.clipboard.writeText(value);
		} catch {
			showToast(t.copyFailed);
			return;
		}
		showToast(t.copied);
		oncopied?.();
	}
</script>

<Button {variant} onclick={copy}>{label}</Button>
