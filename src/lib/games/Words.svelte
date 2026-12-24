<!--
	A title or short text whose words move to the next line whole and are only hyphenated if they are too long on
	their own. A line may also end after the hyphen of a compound; a non-breaking space keeps
	words together.

	Hyphenation in running text also breaks words that would fit on the next line. A word that might be too long
	is therefore a box of its own. All others are in running text: the browser's text search stops at a box, and
	screen readers get a space before and after it (“Mensch- ärgere-”). How much fits in a line is known to the
	surrounding element: it needs `container-type: inline-size`, otherwise every word is a box.

	The space between two words is there twice, but only one is ever drawn. Inside the word, for its name in running text:
	Chromium leaves out a space that is an element's own piece of text between Svelte's comments, and screen readers would
	say “DieSiedlervonCatan”. And after the word, for the eye: a box drops the space at its end.
-->
<script lang="ts">
	/** `names`: the text contains a title or name the person entered, possibly in German. */
	let { text, names = false }: { text: string; names?: boolean } = $props();

	const words = $derived(text.split(/[^\S\u00a0]+/).map((word) => word.split(/(?<=\p{L}-)(?=\p{L})/u)));
	/** Up to 8 and up to 11 characters without the hyphen at the end, matching the widths below. */
	const size = (part: string) => {
		// A range such as “30–45 min” would otherwise break after its dash: as a box it moves to the next line whole.
		if (/–.*\u00a0/.test(part)) return undefined;
		const { length } = part.replace(/-$/, '');
		return length <= 8 ? 'short' : length <= 11 ? 'medium' : undefined;
	};
	/**
	 * Only for the hyphenation: Chromium does not hyphenate capitalised words in English. Titles are often German, and
	 * the German rules split English words acceptably. Words of every size from five characters need it, because in a
	 * narrow area or with large text the short ones are boxes too.
	 */
	const rules = (part: string) => (names && /^\P{L}*\p{Lu}.{4}/u.test(part) ? 'de' : undefined);
</script>

{#each words as parts, n (n)}{n ? ' ' : ''}{#each parts as part, k (k)}<span class={size(part)} lang={rules(part)}>{part}{k === parts.length - 1 && n < words.length - 1 ? ' ' : ''}</span>{/each}{/each}

<style>
	span {
		display: inline-block;
		max-width: 100%;
		hyphens: auto;
		/* The underline of an element does not reach into boxes inside it; this way it applies to the word too. */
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
