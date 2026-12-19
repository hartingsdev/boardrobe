<!-- Blatt über dem Tagebuch, dessen Schließen dahin zurückführt, woher man kam. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { backTo } from '#lib/games/diary.js';
	import Sheet from '#lib/ui/Sheet.svelte';

	interface Props {
		title: string;
		/** Bekommt die Funktion zum Schließen. */
		children: Snippet<[() => void]>;
	}

	let { title, children }: Props = $props();

	/** Das Blatt schließt sofort; die Adresse folgt. */
	let closed = $state(false);
	/** Liegt das Ziel im Verlauf direkt davor, schließt auch der Knopf mit „Zurück“. */
	let cameFromThere = false;

	afterNavigate(({ type, from }) => {
		cameFromThere = type === 'link' && !!from?.url && from.url.pathname + from.url.search === backTo(page.url);
	});

	function close() {
		if (closed) return;
		closed = true;
		if (cameFromThere) history.back();
		else void goto(backTo(page.url), { replace: true, reset: false });
	}
</script>

<Sheet
	{title}
	bind:open={() => !closed, (open) => {
		if (!open) close();
	}}
>
	{@render children(close)}
</Sheet>
