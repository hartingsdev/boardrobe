<script lang="ts">
	import { onMount } from 'svelte';
	import '#lib/ui/theme.css';
	import '#lib/ui/base.css';
	import favicon from '#lib/assets/favicon.svg';
	import { releaseEarlySubmits } from '#lib/ui/early-submit.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Die Seite ist bereit: Formulare, die schon früher abgeschickt wurden, gehen jetzt ab.
	onMount(() => releaseEarlySubmits(window));
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<link rel="manifest" href="/manifest.webmanifest" />
</svelte:head>

{@render children()}
