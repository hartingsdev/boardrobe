// Testseite für die Bausteine aus src/lib/ui. Sie läuft mit einfachem Vite neben der App, gehört
// also nie zu deren Build, und zeigt nebenbei, dass die Bausteine ohne die App auskommen.
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
	root: here('.'),
	cacheDir: here('../../../node_modules/.vite-ui'),
	plugins: [svelte({ configFile: false, compilerOptions: { runes: true } })],
	resolve: { alias: { '$app/state': here('./app-state.ts') } },
	server: { host: '127.0.0.1', hmr: false, fs: { allow: [here('../../..')] } }
});
