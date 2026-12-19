<!--
	Ein Titel oder kurzer Text, jedes Wort als eigener Kasten: Es rutscht ganz in die nächste Zeile und trennt sich,
	mit Trennstrich, nur, wenn es allein zu lang ist. Silbentrennung ohne Kästen kann nur eines von beiden. Auch nach
	dem Bindestrich einer Zusammensetzung darf die Zeile enden; ein geschütztes Leerzeichen hält Wörter zusammen.

	Zwischen Kästen setzt der Browser für Vorleseprogramme ein Leerzeichen („Mensch- ärgere-“). Die Teile einer
	Zusammensetzung stehen deshalb im Fließtext, solange sie sicher in eine Zeile passen. Wie breit die ist, weiß das
	umgebende Element: Es braucht `container-type: inline-size`, sonst bleiben alle Teile Kästen.
-->
<script lang="ts">
	let { text }: { text: string } = $props();

	const words = $derived(text.split(/[^\S\u00a0]+/).map((word) => word.split(/(?<=\p{L}-)(?=\p{L})/u)));
	/** Bis 8 und bis 11 Buchstaben, dazu der Bindestrich; passend zu den Breiten unten. */
	const size = (part: string) => (part.length <= 9 ? 'short' : part.length <= 12 ? 'medium' : undefined);
</script>

{#each words as parts, n (n)}{n ? ' ' : ''}{#each parts as part, k (k)}<span class={parts.length > 1 ? size(part) : undefined}>{part}</span>{/each}{/each}

<style>
	span {
		display: inline-block;
		max-width: 100%;
		hyphens: auto;
		/* Die Unterstreichung eines Elements reicht nicht in Kästen darin; so gilt sie auch für das Wort. */
		text-decoration: inherit;
	}
	@container (min-width: 5.5em) {
		.short {
			display: inline;
			hyphens: manual;
			text-decoration: none;
		}
	}
	@container (min-width: 7.5em) {
		.medium {
			display: inline;
			hyphens: manual;
			text-decoration: none;
		}
	}
</style>
