<!--
	Blatt, das zu einer Adresse gehört: Es ist offen, solange die Komponente da ist, und sein Schließen
	führt zu `back`.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import Sheet from '#lib/ui/Sheet.svelte';

	interface Props {
		title: string;
		/** Pfad und Suche der Seite darunter oder der, von der man kam. */
		back: string;
		/** Bekommt die Funktion zum Schließen. */
		children: Snippet<[() => void]>;
	}

	let { title, back, children }: Props = $props();

	/** Das Blatt schließt sofort; die Adresse folgt. */
	let closed = $state(false);
	/** Liegt das Ziel im Verlauf direkt davor, schließt auch der Knopf mit „Zurück“. */
	let cameFromThere = false;

	afterNavigate(({ type, from }) => {
		cameFromThere = type === 'link' && !!from?.url && from.url.pathname + from.url.search === back;
	});

	function close() {
		if (closed) return;
		closed = true;
		if (cameFromThere) history.back();
		else void goto(back, { replace: true, reset: false });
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
