<!--
	Knopf mit zwei Zuständen, etwa für einen Filter. Mit `name` geht `value` im Formular mit, solange
	er gedrückt ist.
-->
<script lang="ts">
	interface Props {
		label: string;
		pressed: boolean;
		name?: string;
		value?: string | number;
	}

	let { label, pressed = $bindable(), name, value = 'on' }: Props = $props();
</script>

<button type="button" aria-pressed={pressed} onclick={() => (pressed = !pressed)}>{label}</button>
{#if name && pressed}<input type="hidden" {name} {value} />{/if}

<style>
	button {
		/* In einem Raster nur so breit wie der Text, wie eine Pille eben. */
		justify-self: start;
		min-height: var(--tap);
		min-width: var(--tap);
		padding: var(--s1) var(--s4);
		border: 1px solid var(--line-control);
		border-radius: var(--r-pill);
		background: var(--surface);
		text-align: center;
	}
	[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--bg);
	}

	@media (forced-colors: active) {
		[aria-pressed='true'] {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
