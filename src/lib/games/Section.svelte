<!--
	A part of the page of a game that can be folded away. Closed, it shows its most important fact beside the
	heading. Whether a part is open applies to all games and is remembered in this browser.
-->
<script module lang="ts">
	const STORE = 'game-sections';
	/** Only changed in the browser: on the server every page starts with everything closed. */
	const open = $state<Record<string, boolean>>({});
	let loaded = false;

	function load() {
		if (loaded) return;
		loaded = true;
		try {
			const stored: unknown = JSON.parse(localStorage.getItem(STORE) ?? '{}');
			for (const [name, value] of Object.entries(stored ?? {})) open[name] = value === true;
		} catch {
			// Forbidden or unreadable: everything stays closed.
		}
	}
	function remember(name: string, value: boolean) {
		if (!!open[name] === value) return;
		open[name] = value;
		try {
			localStorage.setItem(STORE, JSON.stringify(open));
		} catch {
			// Then it only applies until the page is reloaded.
		}
	}
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';

	interface Props {
		/** Name under which the state is remembered. */
		name: string;
		title: string;
		/** The most important fact, beside the heading. */
		fact: string;
		/** Without content there is nothing to open. */
		children?: Snippet;
	}

	let { name, title, fact, children }: Props = $props();

	const id = $props.id();
	// Now and not only after mounting: whoever opened it before the page was ready keeps it open.
	if (typeof document !== 'undefined') {
		load();
		const served = document.getElementById(id);
		if (served instanceof HTMLDetailsElement && served.open) untrack(() => remember(name, true));
	}
</script>

{#if children}
	<details {id} bind:open={() => !!open[name], (value) => remember(name, value)}>
		<summary>
			<h3>{title}</h3>
			<span class="fact">{fact}</span>
		</summary>
		<div class="content">{@render children()}</div>
	</details>
{:else}
	<div class="row">
		<h3>{title}</h3>
		<span class="fact">{fact}</span>
	</div>
{/if}

<style>
	details,
	.row {
		border-top: 1px solid var(--line);
	}
	summary,
	.row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) 20px;
		align-items: center;
		gap: var(--s3);
		min-height: 60px;
		padding: var(--s2) 0;
	}
	summary {
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	h3 {
		font-family: var(--font-display);
		font-size: var(--text-big);
		font-weight: var(--display-weight);
		line-height: 1.15;
	}
	/* Many categories or a long place: at most two lines, the content has it in full. */
	.fact {
		display: -webkit-box;
		overflow: hidden;
		color: var(--muted);
		font-size: var(--text-small);
		line-height: 1.3;
		text-align: right;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	/* Open, the content says it in full. */
	[open] .fact {
		visibility: hidden;
	}
	summary::after {
		justify-self: center;
		width: 9px;
		height: 9px;
		border: solid currentColor;
		border-width: 0 2px 2px 0;
		translate: 0 -3px;
		rotate: 45deg;
		content: '';
	}
	[open] summary::after {
		translate: 0 2px;
		rotate: 225deg;
	}
	.content {
		display: grid;
		gap: var(--s3);
		padding-bottom: var(--s5);
	}
</style>
