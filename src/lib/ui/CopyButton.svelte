<!--
	Copies a text to the clipboard and reports whether it worked. With `icon` it is a small button with an icon, which
	turns into a check mark for a moment.
-->
<script module lang="ts">
	const COPY = 'M9.5 9h9A1.5 1.5 0 0 1 20 10.5v8a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 8 18.5v-8A1.5 1.5 0 0 1 9.5 9zM16 9V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H8';
	const CHECK = 'M5 12.5l4.5 4.5L19 7.5';
	const CHECK_FOR = 2000;
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import Button from './Button.svelte';
	import IconButton from './IconButton.svelte';
	import { useUiTexts } from './texts.js';
	import { showProblem, showToast } from './Toast.svelte';

	interface Props {
		value: string;
		label: string;
		/** More precise name of the button for screen readers, when several share the same label. */
		description?: string;
		icon?: boolean;
	}

	let { value, label, description, icon = false }: Props = $props();
	const t = useUiTexts();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(timer));

	async function copy() {
		try {
			// Without https or without permission there is no clipboard.
			await navigator.clipboard.writeText(value);
			showToast(t.copied);
			clearTimeout(timer);
			copied = true;
			timer = setTimeout(() => (copied = false), CHECK_FOR);
		} catch {
			copied = false;
			showProblem(t.copyFailed);
		}
	}
</script>

{#if icon}
	<IconButton icon={copied ? CHECK : COPY} {label} {description} onclick={copy} />
{:else}
	<Button aria-label={description} onclick={copy}>{label}</Button>
{/if}
