<!--
	A button, or with `href` a link that looks the same. Without `type` it does not submit a form.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Common = { variant?: 'primary' | 'secondary' | 'danger'; children: Snippet };
	type Props = Common &
		(
			| (Omit<HTMLButtonAttributes, 'class'> & { href?: undefined })
			| (Omit<HTMLAnchorAttributes, 'class'> & { href: string })
		);

	let { variant = 'secondary', children, ...rest }: Props = $props();
</script>

{#if rest.href !== undefined}
	<a {...rest} class={['button', 'gives', variant]}>{@render children()}</a>
{:else}
	<button type="button" {...rest} class={['button', 'gives', variant]}>{@render children()}</button>
{/if}

<style>
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--s2);
		min-height: var(--control);
		padding: var(--s1) var(--s5);
		border: 1.5px solid var(--line-button);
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
	.danger {
		color: var(--danger);
	}
	.button:disabled {
		cursor: default;
		opacity: 0.6;
	}
</style>
