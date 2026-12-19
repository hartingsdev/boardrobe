<!--
	Blatt: bis 719 px von unten, sonst mittiger Dialog. Der Inhalt entsteht bei jedem Öffnen neu.
	Ein Element mit `autofocus` im Inhalt bekommt den Fokus, sonst der Schließen-Knopf.
-->
<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import Toast from './Toast.svelte';

	interface Props {
		open: boolean;
		title: string;
		/** Überschreibt Variablen des Themes für den Kopf, als Wert eines `style`-Attributs. */
		theme?: string;
		children: Snippet;
	}

	let { open = $bindable(), title, theme, children }: Props = $props();

	const titleId = $props.id();
	let dialog: HTMLDialogElement;
	let pressedOutside = false;
	let removed = false;
	onMount(() => () => (removed = true));

	/**
	 * Wer `open` gebunden hat, darf das Schließen ablehnen. Bei wiederholtem Escape schließt der Browser
	 * den Dialog aber, ohne sich aufhalten zu lassen; dann geht er wieder auf.
	 */
	async function reopen() {
		await tick();
		if (open && !removed && !dialog.open) dialog.showModal();
	}

	$effect(() => {
		if (!open) return;
		const element = dialog;
		const opener = document.activeElement;
		element.showModal();
		return () => {
			element.close();
			// Der Browser gibt den Fokus selbst zurück, außer das Blatt wurde offen entfernt.
			if (document.activeElement === document.body && opener instanceof HTMLElement) {
				opener.focus({ preventScroll: true });
			}
		};
	});
</script>

<!-- Tastatur: Escape und der Schließen-Knopf. Die Mausereignisse gelten nur der Fläche daneben:
     Der Inhalt füllt das Blatt, `dialog` selbst ist also nur außerhalb getroffen. Beide Ereignisse
     zählen, damit das Markieren von Text bis nach draußen nicht schließt. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	aria-labelledby={titleId}
	oncancel={(event) => {
		// Escape: gleich den Zustand ändern, denn `close` kommt erst später und träfe sonst ein schon
		// wieder geöffnetes Blatt. Auch ein abgebrochener Dateidialog im Inhalt meldet `cancel`.
		if (event.target !== dialog) return;
		event.preventDefault();
		open = false;
	}}
	onclose={(event) => {
		// Kommt auch nach dem Entfernen des Blatts noch an. Dann hat niemand geschlossen: Die Seite
		// darunter ist schon eine andere und darf nicht auf ein Schließen reagieren.
		if (!removed && !event.currentTarget.open) {
			open = false;
			void reopen();
		}
	}}
	onpointerdown={(event) => (pressedOutside = event.target === dialog)}
	onclick={(event) => {
		if (pressedOutside && event.target === dialog) open = false;
	}}
>
	{#if open}
		<div class="sheet">
			<header class:themed={theme} style={theme}>
				<h2 id={titleId}>{title}</h2>
				<button type="button" aria-label="Schließen" onclick={() => (open = false)}>
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
						<path d="M6 6l12 12M18 6L6 18" />
					</svg>
				</button>
			</header>
			<div class="body">{@render children()}</div>
		</div>
		<Toast at="top" />
	{/if}
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: none;
		max-height: 92dvh;
		margin: auto 0 0;
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: var(--r-sheet) var(--r-sheet) 0 0;
		background: var(--bg);
		color: inherit;
	}
	dialog::backdrop {
		background: var(--backdrop);
	}
	dialog[open] {
		animation: rise 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	@keyframes rise {
		from {
			translate: 0 var(--s6);
			opacity: 0;
		}
	}
	.sheet {
		display: flex;
		flex-direction: column;
		max-height: inherit;
	}
	header {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		padding: var(--s3) var(--s3) var(--s2) var(--s4);
	}
	/* Eigene Fläche: Der Inhalt beginnt mit Abstand darunter. */
	.themed {
		padding-block: var(--s-row);
		background: var(--bg);
		color: var(--ink);
	}
	.themed + .body {
		padding-top: var(--s-field);
	}
	h2 {
		min-width: 0;
	}
	header button {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		padding: 0;
		border: 0;
		border-radius: var(--r-control);
		background: none;
	}
	header button:focus-visible {
		outline-offset: -3px;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.body {
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		/* Beim Fokus bleibt Platz für die Beschriftung darüber und eine feste Knopfzeile darunter. */
		scroll-padding: var(--s6) 0 calc(var(--control) + var(--s6));
		padding: var(--s1) var(--s4) calc(var(--s5) + env(safe-area-inset-bottom));
	}

	@media (min-width: 720px) {
		dialog {
			width: var(--sheet-width);
			margin: auto;
			border-radius: var(--r-sheet);
		}
		header {
			padding: var(--s4) var(--s4) var(--s2) var(--s5);
		}
		.themed {
			padding-block: var(--s-row);
		}
		.body {
			padding-inline: var(--s5);
			padding-bottom: var(--s5);
		}
	}
</style>
