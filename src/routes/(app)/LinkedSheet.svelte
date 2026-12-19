<!--
	Blatt, das zu einer Adresse gehört: Es ist offen, solange die Komponente da ist, und sein Schließen
	führt zu `back`. Mit `unsaved` fragt es vorher nach.
-->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import Button from '#lib/ui/Button.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';

	interface Props {
		title: string;
		/** Pfad und Suche der Seite darunter oder der, von der man kam. */
		back: string;
		/** Farben des Kopfs, siehe `Sheet`. */
		theme?: string;
		/** Es stehen Eingaben im Blatt, die beim Schließen verloren gingen. */
		unsaved?: boolean;
		/** Bekommt die Funktion zum Schließen. */
		children: Snippet<[() => void]>;
	}

	let { title, back, theme, unsaved = false, children }: Props = $props();

	/** Das Blatt schließt sofort; die Adresse folgt. */
	let closed = $state(false);
	let asking = $state(false);
	/** Liegt das Ziel im Verlauf direkt davor, schließt auch der Knopf mit „Zurück“. */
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
		// Neu öffnen, falls die Frage schon offen ist: Das Blatt kann inzwischen über ihr liegen.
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

<Sheet bind:open={asking} title="Eingaben verwerfen?">
	<div class="choice">
		<Button autofocus onclick={() => (asking = false)}>Weiter bearbeiten</Button>
		<Button variant="danger" onclick={leave}>Verwerfen</Button>
	</div>
</Sheet>

<style>
	.choice {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
