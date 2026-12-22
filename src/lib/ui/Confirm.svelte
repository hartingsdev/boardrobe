<!--
	A button that asks for confirmation on the spot before acting. `children` is the confirmation, usually a
	form with its button:

	<Confirm label="Delete" question="Really delete?">
		<form method="POST"><Button type="submit" variant="danger">Yes, delete</Button></form>
	</Confirm>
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
		/** Whether it is asking right now. */
		asking?: boolean;
		children: Snippet;
	}

	let { label, description, icon, question, asking = $bindable(false), children }: Props = $props();

	const t = useUiTexts();

	let root: HTMLElement;

	async function ask(value: boolean) {
		asking = value;
		await tick();
		root.querySelector('button')?.focus();
	}
</script>

<div bind:this={root}>
	{#if asking}
		<p>{question}</p>
		<div class="choice">
			<Button onclick={() => ask(false)}>{t.cancel}</Button>
			{@render children()}
		</div>
	{:else if icon}
		<IconButton danger {icon} {label} {description} onclick={() => ask(true)} />
	{:else}
		<Button variant="danger" aria-label={description} onclick={() => ask(true)}>{label}</Button>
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
