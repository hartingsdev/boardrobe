<!--
	A small round button with only an icon, or with `href` a link that looks the same, for actions that repeat in every
	row of a list. `icon` is the path of a line drawing on 24 x 24. `label` is the short name, which appears on pointing
	at it; `description` the more precise one for screen readers, when several share the same label.

	The circle is smaller than the button: the tap target keeps its size, and buttons in a row need no gap.
-->
<script lang="ts">
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Own = 'class' | 'children' | 'title' | 'aria-label';
	type Common = { icon: string; label: string; description?: string; danger?: boolean };
	type Props = Common &
		((Omit<HTMLButtonAttributes, Own> & { href?: undefined }) | (Omit<HTMLAnchorAttributes, Own> & { href: string }));

	let { icon, label, description = label, danger = false, ...rest }: Props = $props();
</script>

{#snippet drawing()}
	<span>
		<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={icon} /></svg>
	</span>
{/snippet}

{#if rest.href !== undefined}
	<a {...rest} class={['icon', 'gives', { danger }]} title={label} aria-label={description}>{@render drawing()}</a>
{:else}
	<button type="button" {...rest} class={['icon', 'gives', { danger }]} title={label} aria-label={description}>
		{@render drawing()}
	</button>
{/if}

<style>
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap);
		height: var(--tap);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: none;
		color: var(--ink);
	}
	/* Around the circle, not around the larger target: next to each other the outlines would overlap. */
	.icon:focus-visible {
		outline-offset: -3px;
	}
	.icon:disabled {
		cursor: default;
		opacity: 0.6;
	}
	.danger {
		color: var(--danger);
	}
	span {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		/* Visible only where the system replaces the colours and the surface is gone. */
		border: 1.5px solid var(--line-button);
		border-radius: 50%;
		background: var(--surface);
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
