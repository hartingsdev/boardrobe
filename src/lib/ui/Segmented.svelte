<!--
	Choice of exactly one option, as a radio group with the usual arrow keys. If the options do not fit
	in one row at 44 px each, they spread over two. In a form the group needs
	`name`.
-->
<script lang="ts" generics="T extends string | number">
	interface Props {
		label: string;
		options: { value: T; label: string }[];
		value: T;
		name?: string;
		/** Without surfaces behind the options, short ones large: for numbers. */
		plain?: boolean;
	}

	let { label, options, value = $bindable(), name, plain = false }: Props = $props();

	const id = $props.id();
</script>

<fieldset>
	<legend>{label}</legend>
	<div class={['options', plain && 'plain']} style:--count={options.length} style:--half={Math.ceil(options.length / 2)}>
		{#each options as option (option.value)}
			<label class="gives" class:short={option.label.length <= 2}>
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
		margin-bottom: var(--s1);
		padding: 0;
		font-weight: 650;
	}
	.options {
		/* Column width: all in one row, otherwise two rows. The large factor switches between them. */
		--gap: 6px;
		--row: calc((100% - (var(--count) - 1) * var(--gap)) / var(--count) - 0.1px);
		--rows: calc((100% - (var(--half) - 1) * var(--gap)) / var(--half) - 0.1px);
		--needed: calc(var(--count) * var(--tap) + (var(--count) - 1) * var(--gap));
		--column: clamp(var(--row), (var(--needed) - 100%) * 999, var(--rows));
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(var(--column), 1fr));
		gap: var(--gap);
	}
	.plain {
		--gap: 0px;
	}
	label {
		position: relative;
		display: grid;
		place-items: center;
		min-width: 0;
		min-height: var(--control);
		padding: 0 var(--s1);
		border-radius: var(--r-control);
		background: var(--surface);
		font-weight: 600;
		line-height: 1.15;
		text-align: center;
		cursor: pointer;
	}
	.plain label {
		background: none;
	}
	.plain .short {
		font-size: var(--text-big);
		font-weight: 650;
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
		z-index: 1;
		outline: 3px solid var(--ink);
		outline-offset: 2px;
	}

	/* Four words side by side, the longest being “Medium”, still fit. */
	@media (max-width: 359px) {
		label:not(.short) {
			font-size: var(--text-small);
		}
	}
	@media (forced-colors: active) {
		label:has(:checked) {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
