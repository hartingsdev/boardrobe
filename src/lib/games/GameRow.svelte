<!--
	A game as a row of a list: small picture, title and below it whatever `children` supplies as `span` or lines.
	The whole row opens `href`.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes } from 'svelte/elements';
	import Poster from '#lib/games/Poster.svelte';
	import Words from '#lib/games/Words.svelte';
	import type { PosterGame } from '#lib/shared/poster-source.js';

	interface Props extends Omit<HTMLAnchorAttributes, 'class'> {
		game: PosterGame;
		href: string;
		children?: Snippet;
	}

	let { game, href, children, ...rest }: Props = $props();
</script>

<a {href} {...rest}>
	<span class="picture"><Poster {game} /></span>
	<span class="text">
		<b><Words text={game.title} names /></b>
		{@render children?.()}
	</span>
</a>

<style>
	a {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s-row);
		min-width: 0;
		min-height: 88px;
		padding: var(--s2) 0;
		border-radius: var(--r-image);
		color: inherit;
		text-decoration: none;
	}
	.picture {
		flex: none;
		width: 54px;
	}
	.text {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	b {
		display: block;
		/* For `Words`. */
		container-type: inline-size;
		font-size: var(--text-strong);
		line-height: 1.2;
	}
	/* Without specificity, so that the list can show individual lines differently. */
	:where(.text) > :global(:where(span)) {
		display: block;
		color: var(--muted);
		font-size: var(--text-small);
		line-height: 1.4;
	}
	@media (hover: hover) {
		a:hover b {
			text-decoration: underline;
		}
	}
</style>
