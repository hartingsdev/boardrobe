<!--
	Sheet that belongs to an address: it is open as long as the component is there, and closing it leads
	to `back`. With `unsaved` it asks first.
-->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';

	const t = useTexts();

	interface Props {
		title: string;
		/** Path and search of the page below or of the one you came from. */
		back: string;
		/** Colours of the header, see `Sheet`. */
		theme?: string;
		/** The sheet holds inputs that closing would lose. */
		unsaved?: boolean;
		/** Gets the function for closing. */
		children: Snippet<[() => void]>;
	}

	let { title, back, theme, unsaved = false, children }: Props = $props();

	/** The sheet closes immediately; the address follows. */
	let closed = $state(false);
	let asking = $state(false);
	/** If the target is directly before it in the history, the button closes with “Back” too. */
	let cameFromThere = false;

	afterNavigate(({ type, from }) => {
		cameFromThere = type === 'link' && !!from?.url && from.url.pathname + from.url.search === back;
	});

	function close() {
		if (closed) return;
		if (unsaved) void ask();
		else leave();
	}

	async function ask() {
		// Open anew in case the question is already open: the sheet may lie on top of it by now.
		asking = false;
		await tick();
		asking = true;
	}

	function leave() {
		asking = false;
		closed = true;
		if (cameFromThere) history.back();
		else void goto(back, { replace: true, reset: false });
	}
</script>

<Sheet
	{title}
	{theme}
	bind:open={() => !closed, (open) => {
		if (!open) close();
	}}
>
	{@render children(close)}
</Sheet>

<Sheet bind:open={asking} title={t.common.discardTitle}>
	<div class="choice">
		<Button autofocus onclick={() => (asking = false)}>{t.common.keepEditing}</Button>
		<Button variant="danger" onclick={leave}>{t.common.discard}</Button>
	</div>
</Sheet>

<style>
	.choice {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
