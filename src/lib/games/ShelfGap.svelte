<!--
	A shelf full of boxes with one gap, and a meeple in it that looks around once. Decoration as wide as the space it is
	given and as high; the middle always shows, the rest is cut off at the sides. Follows the light and the dark theme.
-->
<script lang="ts">
	import { MEEPLE } from '#lib/games/scenes.js';
	import { FLOOR, REACH, SHELF_BOXES } from '#lib/games/shelf-gap.js';

	const across = { x: -REACH, width: 2 * REACH };
</script>

<svg viewBox="{-REACH} 0 {2 * REACH} 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
	<rect class="inside" {...across} y={FLOOR + 14} height="110" />
	<!-- Fixed drawing from shelf-gap.ts, never text from users. -->
	<g>{@html SHELF_BOXES}</g>
	<g transform="translate(-48 {FLOOR - 86}) scale(4)"><path class="meeple" d={MEEPLE} /></g>
	<rect class="board" {...across} y={FLOOR} height="14" />
</svg>

<style>
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	.inside {
		fill: var(--bg);
	}
	.board {
		fill: var(--bar);
	}
	.meeple {
		fill: var(--brand);
		transform-box: fill-box;
		transform-origin: 50% 100%;
	}
	@media (prefers-reduced-motion: no-preference) {
		.meeple {
			animation: look 3.6s 0.6s ease-in-out;
		}
		@keyframes look {
			25% {
				rotate: -9deg;
			}
			60% {
				rotate: 8deg;
			}
		}
	}
	/* The colours of the system may have the board vanish in the background. */
	@media (forced-colors: active) {
		.inside {
			fill: Canvas;
		}
		.board,
		.meeple {
			fill: CanvasText;
		}
	}
</style>
