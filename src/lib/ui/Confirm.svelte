<!--
	A button that asks for confirmation on the spot before acting. `children` is the confirmation, usually a
	form with its button:

	<Confirm label="Delete" question="Really delete?">
		<form method="POST"><Button type="submit" variant="danger">Yes, delete</Button></form>
	</Confirm>

	The question names the group of its buttons, so that a screen reader says it along with the focused one. Escape takes
	the question back, not the dialog around it. With `busy`, what was confirmed is under way and cannot be taken back.
-->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import Button from './Button.svelte';
	import IconButton from './IconButton.svelte';
	import { useUiTexts } from './texts.js';

	interface Props {
		label: string;
		/** More precise name of the button for screen readers, when several share the same label. */
		description?: string;
		/** Path of a line drawing on 24 x 24: the button that asks is then a small one with this icon. */
		icon?: string;
		question: string;
		variant?: 'secondary' | 'danger';
		disabled?: boolean;
		busy?: boolean;
		/** Whether it is asking right now. */
		asking?: boolean;
		children: Snippet;
	}

	let {
		label,
		description,
		icon,
		question,
		variant = 'danger',
		disabled,
		busy = false,
		asking = $bindable(false),
		children
	}: Props = $props();

	const t = useUiTexts();

	const id = $props.id();
	let root: HTMLElement;

	async function ask(value: boolean) {
		if (busy) return;
		asking = value;
		await tick();
		root.querySelector('button')?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !asking) return;
		event.preventDefault();
		event.stopPropagation();
		void ask(false);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={root} role={asking ? 'group' : undefined} aria-labelledby={asking ? id : undefined} {onkeydown}>
	{#if asking}
		<p {id}>{question}</p>
		<div class="choice">
			<Button {busy} onclick={() => ask(false)}>{t.cancel}</Button>
			{@render children()}
		</div>
	{:else if icon}
		<IconButton danger {icon} {label} {description} {disabled} onclick={() => ask(true)} />
	{:else}
		<Button {variant} {disabled} aria-label={description} onclick={() => ask(true)}>{label}</Button>
	{/if}
</div>

<style>
	p {
		margin-bottom: var(--s2);
		font-weight: 600;
	}
	.choice {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
