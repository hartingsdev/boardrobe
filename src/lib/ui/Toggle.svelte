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
		/** Als Schieber statt als Pille. */
		slider?: boolean;
		/** Genauere Erklärung für Vorleseprogramme. */
		description?: string;
	}

	let {
		label,
		pressed = $bindable(),
		name,
		value = 'on',
		type = 'button',
		disabled = false,
		slider = false,
		description
	}: Props = $props();

	const id = $props.id();
	const describedBy = $derived(description ? `${id}-description` : undefined);
</script>

{#snippet content()}{#if slider}<span class="track"></span>{/if}{label}{/snippet}

{#if type === 'submit'}
	<button class:slider {name} {value} aria-pressed={pressed} aria-describedby={describedBy} {disabled}>{@render content()}</button>
{:else}
	<button
		class:slider
		type="button"
		aria-pressed={pressed}
		aria-describedby={describedBy}
		{disabled}
		onclick={() => (pressed = !pressed)}>{@render content()}</button
	>
	{#if name && pressed}<input type="hidden" {name} {value} />{/if}
{/if}
{#if description}<span class="visually-hidden" id={describedBy}>{description}</span>{/if}

<style>
	button {
		/* In einem Raster nur so breit wie der Text, wie eine Pille eben. */
		justify-self: start;
		min-height: var(--tap);
		min-width: var(--tap);
		max-width: 100%;
		padding: var(--s1) var(--s4);
		border: 1.5px solid var(--line-button);
		border-radius: var(--r-control);
		background: var(--surface);
		color: var(--ink);
		font-weight: 600;
		text-align: center;
		overflow-wrap: anywhere;
	}
	[aria-pressed='true'] {
		border-color: var(--action);
		background: var(--action);
		color: var(--on-action);
	}
	/* Gesperrt: gestrichelt und blass, ohne Fläche; gedrückt bleibt gedrückt. */
	button:disabled:not([aria-pressed='true']) {
		border: 1.5px dashed var(--line-control);
		background: transparent;
		color: var(--muted);
		opacity: 0.6;
	}
	.slider,
	.slider[aria-pressed='true'] {
		display: inline-flex;
		align-items: center;
		gap: var(--s2);
		min-height: var(--control);
		padding: 0;
		border-color: transparent;
		background: none;
		color: var(--ink);
	}
	.track {
		position: relative;
		flex: none;
		width: var(--control);
		height: calc(20px + 2 * var(--s1));
		border-radius: var(--r-control);
		background: var(--line-control);
	}
	.track::after {
		position: absolute;
		inset: var(--s1) auto var(--s1) var(--s1);
		width: 20px;
		border-radius: 50%;
		background: var(--bg);
		content: '';
		transition: translate 0.15s;
	}
	[aria-pressed='true'] .track {
		background: var(--action);
	}
	[aria-pressed='true'] .track::after {
		translate: 20px 0;
	}

	@media (forced-colors: active) {
		.track {
			border: 1px solid;
		}
		.track::after {
			background: ButtonText;
		}
		[aria-pressed='true']:not(.slider) {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
