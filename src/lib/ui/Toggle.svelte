<!--
	Knopf mit zwei Zuständen, etwa für einen Filter. Mit `name` geht `value` im Formular mit, solange
	er gedrückt ist. Mit `type="submit"` schaltet er nicht selbst um, sondern sendet das Formular mit
	`name` und `value` ab. `disabled` sperrt ihn; ein gesperrter, gedrückter Knopf sendet weiter.
-->
<script lang="ts">
	interface Props {
		label: string;
		pressed: boolean;
		name?: string;
		value?: string | number;
		type?: 'button' | 'submit';
		disabled?: boolean;
	}

	let { label, pressed = $bindable(), name, value = 'on', type = 'button', disabled = false }: Props = $props();
</script>

{#if type === 'submit'}
	<button {name} {value} aria-pressed={pressed} {disabled}>{label}</button>
{:else}
	<button type="button" aria-pressed={pressed} {disabled} onclick={() => (pressed = !pressed)}>{label}</button>
	{#if name && pressed}<input type="hidden" {name} {value} />{/if}
{/if}

<style>
	button {
		/* In einem Raster nur so breit wie der Text, wie eine Pille eben. */
		justify-self: start;
		min-height: var(--tap);
		min-width: var(--tap);
		max-width: 100%;
		padding: var(--s1) var(--s4);
		border: 1px solid var(--line-control);
		border-radius: var(--r-pill);
		background: var(--surface);
		text-align: center;
		overflow-wrap: anywhere;
	}
	[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--bg);
	}
	/* Gesperrt: gestrichelt und blass, ohne Fläche; gedrückt bleibt gedrückt. */
	button:disabled:not([aria-pressed='true']) {
		border-style: dashed;
		background: transparent;
		color: var(--muted);
		opacity: 0.6;
	}

	@media (forced-colors: active) {
		[aria-pressed='true'] {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
