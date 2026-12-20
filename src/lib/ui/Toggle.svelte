<!--
	Button with two states, for a filter for example. With `name`, `value` goes along in the form as long as
	it is pressed. With `type="submit"` it does not flip itself but submits the form with `name` and
	`value`. `disabled` locks it; a locked, pressed button is still submitted.
-->
<script lang="ts">
	import { pop } from './motion.js';

	interface Props {
		label: string;
		pressed: boolean;
		name?: string;
		value?: string | number;
		type?: 'button' | 'submit';
		disabled?: boolean;
		/** As a slider instead of a pill; a text that is too long is truncated. */
		slider?: boolean;
	}

	let {
		label,
		pressed = $bindable(),
		name,
		value = 'on',
		type = 'button',
		disabled = false,
		slider = false
	}: Props = $props();
</script>

{#snippet content()}{#if slider}<span class="track"></span><span class="text">{label}</span>{:else}{label}{/if}{/snippet}

{#if type === 'submit'}
	<button class={['gives', slider && 'slider']} {name} {value} aria-pressed={pressed} {disabled}>{@render content()}</button>
{:else}
	<button
		class={['gives', slider && 'slider']}
		type="button"
		aria-pressed={pressed}
		{disabled}
		onclick={(event) => {
			pressed = !pressed;
			if (pressed && !slider) pop(event.currentTarget);
		}}>{@render content()}</button
	>
	{#if name && pressed}<input type="hidden" {name} {value} />{/if}
{/if}

<style>
	button {
		/* In a grid only as wide as the text, just like a pill. */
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
	/* Locked: dashed and pale, without a surface; pressed stays pressed. */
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
		min-width: 0;
		min-height: var(--control);
		padding: 0;
		border-color: transparent;
		background: none;
		color: var(--ink);
	}
	/* Too long for the space: truncated. The whole text remains the name of the button. */
	.text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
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
