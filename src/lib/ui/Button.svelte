<!--
	Schaltfläche, mit `href` ein Link im selben Aussehen. Ohne `type` sendet sie kein Formular ab.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Common = { variant?: 'primary' | 'secondary' | 'outline' | 'danger'; children: Snippet };
	type Props = Common &
		(
			| (Omit<HTMLButtonAttributes, 'class'> & { href?: undefined })
			| (Omit<HTMLAnchorAttributes, 'class'> & { href: string })
		);

	let { variant = 'secondary', children, ...rest }: Props = $props();
</script>

{#if rest.href !== undefined}
	<a {...rest} class={['button', variant]}>{@render children()}</a>
{:else}
	<button type="button" {...rest} class={['button', variant]}>{@render children()}</button>
{/if}

<style>
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--s2);
		min-height: var(--control);
		padding: var(--s1) var(--s4);
		border: 1px solid var(--line-control);
		border-radius: var(--r-control);
		background: var(--surface);
		color: var(--ink);
		font-weight: 650;
		text-align: center;
		text-decoration: none;
	}
	.primary {
		border-color: var(--action);
		background: var(--action);
		color: var(--on-action);
	}
	.outline {
		border-color: var(--action);
		color: var(--action);
	}
	.danger {
		border-color: var(--danger);
		color: var(--danger);
	}
	.button:disabled {
		cursor: default;
		opacity: 0.6;
	}
</style>
