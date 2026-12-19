<script lang="ts">
	import { page } from '$app/state';
	import AppShell from '#lib/ui/AppShell.svelte';
	import { appName, nav } from '../nav.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<AppShell title={appName} {nav} current={page.url.pathname} {children} />
