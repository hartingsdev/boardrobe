// Test page for the components from src/lib/ui. It runs with plain Vite beside the app, so it is
// never part of its build, and incidentally shows that the components manage without the app.
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
	root: here('.'),
	cacheDir: here('../../../node_modules/.vite-ui'),
	plugins: [svelte({ configFile: false, compilerOptions: { runes: true } })],
	server: { host: '127.0.0.1', hmr: false, fs: { allow: [here('../../..')] } }
});
