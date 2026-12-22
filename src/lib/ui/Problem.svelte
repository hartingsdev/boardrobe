<!--
	Why something did not work, if no field is to blame. Belongs right above the button that was pressed. If it is out of
	sight all the same, because the form was sent with Enter, it comes into view; the focus stays where it is.
-->
<script lang="ts">
	import { topDialog } from './focus.js';

	let { text }: { text: string | null | undefined } = $props();

	function show(element: HTMLElement) {
		// The same message may stand in the page below an open sheet, which should not move.
		if (topDialog()?.contains(element) === false) return;
		const { left, top, bottom } = element.getBoundingClientRect();
		const seen = (y: number) => element.contains(document.elementFromPoint(left + 1, y));
		if (!seen(top + 1) || !seen(bottom - 1)) element.scrollIntoView({ block: 'nearest' });
	}
</script>

{#if text}<p role="alert" {@attach show}>{text}</p>{/if}

<style>
	p {
		color: var(--danger);
		font-weight: 600;
	}
</style>
