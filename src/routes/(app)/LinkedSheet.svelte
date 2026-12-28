<!--
	Sheet that belongs to an address: it is open as long as the component is there. Closing it leads back to the page it
	was opened from, or to `back` if that is not known. With `unsaved` it asks first, also on the browser's Back.
-->
<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import LeaveGuard from '#lib/games/LeaveGuard.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';

	interface Props {
		title: string;
		/** Path and search of the page below, for whoever opened the address directly. */
		back: string;
		/** Colours of the header, see `Sheet`. */
		theme?: string;
		/** The sheet holds inputs that closing would lose. */
		unsaved?: boolean;
		/** These inputs are being sent, so that closing loses nothing. */
		onItsWay?: boolean;
		/** Gets the function for closing. */
		children: Snippet<[() => void]>;
	}

	let { title, back, theme, unsaved = false, onItsWay = false, children }: Props = $props();

	/** The sheet closes immediately; the address follows. */
	let closed = $state(false);
	let guard: LeaveGuard;
	/** A link in the app led here, so the page before it in the history is the way back. */
	let opened = false;

	afterNavigate(({ type, from, to }) => {
		// A change to this very page, as after staying without a connection, leaves the history as it was.
		if (type === 'goto' && from?.url.href === to?.url.href) return;
		opened = type === 'link' && !!from?.url;
	});

	// Whoever left with Back in the meantime is not sent back once more by an action that closes the sheet.
	onMount(() => () => void (closed = true));

	function close() {
		if (closed) return;
		if (unsaved && !onItsWay) void guard.ask(leave);
		else leave();
	}

	function leave() {
		closed = true;
		if (opened) history.back();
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

<LeaveGuard bind:this={guard} unsaved={unsaved && !closed} onItsWay={() => onItsWay} />
