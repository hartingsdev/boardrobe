<!-- Was hier fehlt und wie es weitergeht, wenn es nichts anzuzeigen gibt. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		text: string;
		action?: Snippet;
	}

	let { title, text, action }: Props = $props();
</script>

<div class="empty">
	<h2>{title}</h2>
	<p>{text}</p>
	{#if action}<div class="action">{@render action()}</div>{/if}
</div>

<style>
	.empty {
		display: grid;
		gap: var(--s2);
		justify-items: start;
		max-width: 34rem;
		padding: var(--s5) 0;
	}
	p {
		color: var(--muted);
	}
	.action {
		margin-top: var(--s2);
	}
</style>
