<!--
	Eine ganze Seite über der Seite darunter, die ihre Stelle behält. Wie beim Sheet fängt sie den Fokus, Escape
	und der Schließen-Knopf melden `onclose`; wer sie benutzt, setzt dann `open`. Der Server liefert sie schon
	offen mit, und der Schließen-Knopf ist ein Link zu `back`: So geht beides auch ohne JavaScript.

	`theme` überschreibt Variablen des Themes für alles darin, als Wert eines `style`-Attributs.
-->
<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import Toast from './Toast.svelte';

	interface Props {
		open: boolean;
		/** Kennung der Überschrift im Inhalt, die der Seite den Namen gibt. */
		labelledby: string;
		/** Adresse der Seite darunter. */
		back: string;
		onclose: () => void;
		theme?: string;
		children: Snippet;
	}

	let { open, labelledby, back, onclose, theme, children }: Props = $props();

	const id = $props.id();
	const server = typeof document === 'undefined';
	/** Vom Server geliefert und schon zu sehen: Dann soll nichts mehr hereinfahren. */
	const served = server || document.getElementById(id) !== null;
	let dialog: HTMLDialogElement;
	let closer = $state<HTMLElement>();
	let removed = false;
	onMount(() => () => (removed = true));

	$effect(() => {
		if (!open) return;
		const element = dialog;
		const root = document.documentElement;
		const opener = document.activeElement;
		// Offen vom Server heißt nur: zu sehen. Erst so macht der Dialog den Rest der Seite unbedienbar.
		element.removeAttribute('open');
		element.showModal();
		// Sonst bekäme ihn der Bereich, der rollt.
		untrack(() => closer)?.focus();
		// Der Streifen, den die Seite für ihre Bildlaufleiste freihält, gehört jetzt optisch hierher.
		root.style.background = getComputedStyle(element).backgroundColor;
		return () => {
			root.style.background = '';
			element.close();
			// Der Browser gibt den Fokus selbst zurück, außer die Seite wurde offen entfernt.
			if (document.activeElement === document.body && opener instanceof HTMLElement) {
				opener.focus({ preventScroll: true });
			}
		};
	});

	/**
	 * Bei wiederholtem Escape schließt der Browser den Dialog, ohne zu fragen. Das Ereignis kommt auch nach dem
	 * Entfernen noch an. Dann hat niemand geschlossen: Die Seite darunter ist schon eine andere, und `onclose` darf
	 * dort nicht weiterblättern.
	 */
	async function closedByBrowser(event: Event & { currentTarget: HTMLDialogElement }) {
		if (removed || event.currentTarget.open || !open) return;
		onclose();
		await tick();
		if (open && !removed && !dialog.open) dialog.showModal();
	}

	function follow(event: MouseEvent) {
		const plain = event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
		if (!plain) return;
		event.preventDefault();
		onclose();
	}
</script>

<dialog
	{id}
	bind:this={dialog}
	class:enter={!served}
	open={untrack(() => served && open)}
	aria-labelledby={labelledby}
	style={theme}
	oncancel={(event) => {
		// Auch ein abgebrochener Dateidialog im Inhalt meldet `cancel`.
		if (event.target !== dialog) return;
		event.preventDefault();
		onclose();
	}}
	onclose={closedByBrowser}
>
	{#if open}
		<div class="scroll">
			<a class="close" href={back} aria-label="Schließen" bind:this={closer} onclick={follow}>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</a>
			{@render children()}
		</div>
		<Toast at="edge" />
	{/if}
</dialog>

<style>
	dialog {
		position: fixed;
		inset: 0;
		z-index: 4;
		width: 100%;
		max-width: none;
		height: 100dvh;
		max-height: none;
		margin: 0;
		padding: 0;
		overflow: hidden;
		border: 0;
		background: var(--bg);
		color: var(--ink);
	}
	dialog::backdrop {
		background: none;
	}
	.scroll {
		height: 100%;
		overflow: hidden auto;
		overscroll-behavior: contain;
	}
	.enter[open] {
		animation: rise 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	@keyframes rise {
		from {
			translate: 0 var(--s6);
			opacity: 0;
		}
	}
	.close {
		position: fixed;
		top: calc(var(--s3) + env(safe-area-inset-top));
		right: calc(var(--s3) + env(safe-area-inset-right));
		z-index: 2;
		display: grid;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		border-radius: 50%;
		background: var(--action);
		color: var(--on-action);
		/* Hebt ihn von allem ab, worüber er beim Rollen liegt, auch von Knöpfen in derselben Farbe. */
		box-shadow: 0 0 0 3px var(--bg);
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
</style>
