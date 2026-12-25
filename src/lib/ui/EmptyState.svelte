<!-- What is missing here and how to go on when there is nothing to show; optionally with a picture as decoration. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		text: string;
		/** Heading of the whole page instead of a section. */
		page?: boolean;
		/** Fills the width it is given. */
		picture?: Snippet;
		action?: Snippet;
	}

	let { title, text, page = false, picture, action }: Props = $props();
</script>

<div class="empty">
	{#if picture}<div class="picture" aria-hidden="true">{@render picture()}</div>{/if}
	<div class="text">
		<svelte:element this={page ? 'h1' : 'h2'} tabindex={page ? -1 : undefined}>{title}</svelte:element>
		<p>{text}</p>
		{#if action}<div class="action">{@render action()}</div>{/if}
	</div>
</div>

<style>
	.empty {
		display: grid;
		gap: var(--s5);
		padding: var(--s3) 0 var(--s5);
	}
	.picture {
		width: 148px;
	}
	.text {
		display: grid;
		gap: var(--s2);
		justify-items: start;
		min-width: 0;
		max-width: 34rem;
	}
	p {
		color: var(--muted);
	}
	.action {
		width: 100%;
		margin-top: var(--s2);
	}

	/* Low screen: the action below should be visible without scrolling. */
	@media (max-width: 719px) and (max-height: 700px) {
		.picture {
			width: 96px;
		}
	}
	@media (min-width: 720px) {
		.empty:has(.picture) {
			grid-template-columns: 220px minmax(0, 1fr);
			gap: var(--s-column);
			align-items: center;
		}
		.picture {
			width: auto;
		}
	}
</style>
