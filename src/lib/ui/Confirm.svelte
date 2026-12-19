<!--
	Knopf, der vor dem Ausführen an Ort und Stelle nachfragt. `children` ist die Bestätigung, meist ein
	Formular mit seinem Knopf:

	<Confirm label="Löschen" question="Wirklich löschen?">
		<form method="POST"><Button type="submit" variant="danger">Ja, löschen</Button></form>
	</Confirm>
-->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import Button from './Button.svelte';

	interface Props {
		label: string;
		/** Genauer Name des Knopfs für Vorleseprogramme, wenn mehrere gleich heißen. */
		description?: string;
		question: string;
		children: Snippet;
	}

	let { label, description, question, children }: Props = $props();

	let asking = $state(false);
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
			<Button onclick={() => ask(false)}>Abbrechen</Button>
			{@render children()}
		</div>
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
