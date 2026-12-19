<!--
	Auswahl genau einer Option, als Radiogruppe mit den üblichen Pfeiltasten. Passen die Optionen mit
	je 44 px nicht in eine Zeile, verteilen sie sich auf zwei. In einem Formular braucht die Gruppe
	`name`.
-->
<script lang="ts" generics="T extends string | number">
	interface Props {
		label: string;
		options: { value: T; label: string }[];
		value: T;
		name?: string;
	}

	let { label, options, value = $bindable(), name }: Props = $props();

	const id = $props.id();
</script>

<fieldset>
	<legend>{label}</legend>
	<div class="options" style:--count={options.length} style:--half={Math.ceil(options.length / 2)}>
		{#each options as option (option.value)}
			<label>
				<input type="radio" name={name ?? id} value={option.value} bind:group={value} />
				{option.label}
			</label>
		{/each}
	</div>
</fieldset>

<style>
	fieldset {
		width: 100%;
		min-width: 0;
		padding: 0;
		border: 0;
	}
	legend {
		margin-bottom: var(--s2);
		padding: 0;
		font-weight: 600;
	}
	.options {
		/* Spaltenbreite: alle in einer Zeile, sonst zwei Zeilen. Der große Faktor schaltet um. */
		--row: calc(99.9% / var(--count));
		--rows: calc(99.9% / var(--half));
		--column: clamp(var(--row), (var(--count) * var(--tap) - 100%) * 999, var(--rows));
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(var(--column), 1fr));
		overflow: hidden;
		border: 1px solid var(--line-control);
		border-radius: var(--r-control);
		background: var(--surface);
	}
	label {
		position: relative;
		display: grid;
		place-items: center;
		min-width: 0;
		min-height: var(--control);
		/* Trennlinien links und oben; die am Rand verschwinden unter dem Rahmen. */
		box-shadow:
			-1px 0 var(--line-control),
			0 -1px var(--line-control);
		font-weight: 600;
		text-align: center;
		cursor: pointer;
	}
	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}
	label:has(:checked) {
		background: var(--action);
		color: var(--on-action);
	}
	label:has(:focus-visible) {
		outline: 3px solid var(--action);
		outline-offset: -4px;
	}
	label:has(:checked:focus-visible) {
		outline-color: var(--on-action);
	}

	@media (forced-colors: active) {
		label:has(:checked) {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
