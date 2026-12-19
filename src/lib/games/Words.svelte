<!--
	Ein Titel oder kurzer Text, dessen Wörter ganz in die nächste Zeile rutschen und sich, mit Trennstrich, nur
	trennen, wenn sie allein zu lang sind. Auch nach dem Bindestrich einer Zusammensetzung darf die Zeile enden; ein
	geschütztes Leerzeichen hält Wörter zusammen.

	Silbentrennung im Fließtext trennt auch Wörter, die in die nächste Zeile passten. Ein Wort, das zu lang sein könnte,
	ist deshalb ein eigener Kasten. Alle anderen stehen im Fließtext: An einem Kasten endet die Textsuche des Browsers,
	und Vorleseprogramme bekommen davor und danach ein Leerzeichen („Mensch- ärgere-“). Wie viel in eine Zeile passt,
	weiß das umgebende Element: Es braucht `container-type: inline-size`, sonst ist jedes Wort ein Kasten.
-->
<script lang="ts">
	let { text }: { text: string } = $props();

	const words = $derived(text.split(/[^\S\u00a0]+/).map((word) => word.split(/(?<=\p{L}-)(?=\p{L})/u)));
	/** Bis 8 und bis 11 Zeichen ohne den Bindestrich am Ende, passend zu den Breiten unten. */
	const size = (part: string) => {
		const { length } = part.replace(/-$/, '');
		return length <= 8 ? 'short' : length <= 11 ? 'medium' : undefined;
	};
</script>

{#each words as parts, n (n)}{n ? ' ' : ''}{#each parts as part, k (k)}<span class={size(part)}>{part}</span>{/each}{/each}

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
