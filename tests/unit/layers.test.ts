import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseSvelte } from 'svelte/compiler';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';

/**
 * The layers of AGENTS.md (“Architecture”): what each folder of src/lib/ may import from the app, besides itself.
 * Everything else in src/ is out of bounds: the other layers, the routes and files directly in src/lib/.
 */
const LAYERS: Record<string, string[]> = {
	texts: [],
	shared: ['texts'],
	ui: [],
	games: ['shared', 'texts', 'ui'],
	server: ['shared', 'texts']
};
/** These layers run on the server and in the browser: no Node modules and no other packages. */
const PACKAGES: Record<string, string[] | undefined> = {
	/** For the texts that a component finds in its context. */
	texts: ['svelte'],
	shared: ['zod']
};

const src = fileURLToPath(new URL('../../src/', import.meta.url));

/** Everything the file imports, in all forms: `import`, `export … from`, `import()` and types with `import('…')`. */
function importsOf(file: string, source: string): string[] {
	const found: string[] = [];
	const visit = (node: unknown): void => {
		if (typeof node !== 'object' || node === null) return;
		const { type, source: from } = node as { type?: string; source?: unknown };
		if (typeof type === 'string' && /^(?:Import(?:Declaration|Expression)|Export(?:Named|All)Declaration|TSImportType)$/.test(type)) {
			// Svelte's parser calls the module of a type `argument`.
			const name = from ?? (node as { argument?: unknown }).argument;
			if (name) found.push(moduleName(name, file));
		}
		for (const child of Object.values(node)) visit(child);
	};
	if (file.endsWith('.svelte')) visit(parseSvelte(source, { modern: true }));
	else {
		const { program, errors } = parseSync(file, source);
		if (errors.length > 0) throw new Error(`${file}: ${errors[0].message}`);
		visit(program);
	}
	return found;
}

/** The name as it is written; one put together at run time cannot be checked and is an error. */
function moduleName(node: unknown, file: string): string {
	const { value, literal, quasis } = node as {
		value?: unknown;
		literal?: { value?: unknown };
		quasis?: { value: { cooked: string } }[];
	};
	const name = value ?? literal?.value ?? (quasis?.length === 1 ? quasis[0].value.cooked : undefined);
	if (typeof name !== 'string') throw new Error(`${file}: write the name of an imported module as plain text.`);
	return name;
}

/** The path below src/ that an import leads to, or `null` for a package. */
function target(file: string, name: string): string | null {
	const alias = /^[#$]lib(?=\/|$)/;
	if (!alias.test(name) && !name.startsWith('.')) return null;
	const path = alias.test(name) ? resolve(src, name.replace(alias, 'lib')) : resolve(src, dirname(file), name);
	return path.startsWith(src) ? path.slice(src.length) : path;
}

/** The imports of a file (path below src/) that its layer does not allow. */
function forbidden(file: string, source: string): string[] {
	const layer = file.split('/')[1];
	return importsOf(file, source).filter((name) => {
		const path = target(file, name);
		if (path === null) return !(PACKAGES[layer]?.includes(name) ?? true);
		return ![layer, ...LAYERS[layer]].some((allowed) => path.startsWith(`lib/${allowed}/`));
	});
}

const files = readdirSync(`${src}lib`, { recursive: true, encoding: 'utf8' })
	.filter((name) => name.includes('/') && /\.(?:[jt]s|svelte)$/.test(name))
	.map((name) => `lib/${name}`);

describe('the layers of src/lib/', () => {
	it('every folder with code is a layer', () => {
		expect([...new Set(files.map((file) => file.split('/')[1]))].sort()).toEqual(Object.keys(LAYERS).sort());
	});

	it.each(files)('%s imports only what its layer allows', (file) => {
		expect(forbidden(file, readFileSync(src + file, 'utf8'))).toEqual([]);
	});
});

describe('the rule itself', () => {
	const forms = (name: string) => [
		`import { a } from '${name}';`,
		`import '${name}';`,
		`import type { A } from '${name}';`,
		`import { type A } from '${name}';`,
		`export { a } from '${name}';`,
		`export * from '${name}';`,
		`export type { A } from '${name}';`,
		`const a = () => import('${name}');`,
		`const a = () => import(\`${name}\`);`,
		`let a: import('${name}').A;`,
		`let a: typeof import('${name}');`
	];
	const names = ['#lib/server/db.js', '$lib/server/db.js', '../server/db.js', './../../lib/server/db.js', '#lib/ui/../server/db.js'];

	it.each(names.flatMap((name) => forms(name).map((code) => [code, name])))('finds %s', (code, name) => {
		expect(forbidden('lib/games/a.ts', code)).toEqual([name]);
		// `export … from` is not possible in the script of a component, but in its module script.
		expect(forbidden('lib/games/A.svelte', `<script module lang="ts">\n${code}\n</script>`)).toEqual([name]);
		if (!code.startsWith('export')) expect(forbidden('lib/games/A.svelte', `<script lang="ts">\n${code}\n</script>`)).toEqual([name]);
	});

	it('finds an import in the markup of a component', () => {
		expect(forbidden('lib/ui/A.svelte', `{#await import('#lib/games/A.svelte') then a}{a}{/await}`)).toEqual(['#lib/games/A.svelte']);
	});

	it.each([
		['shared', ['server', 'games', 'ui']],
		['texts', ['server', 'games', 'shared', 'ui']],
		['ui', ['server', 'games', 'shared', 'texts']],
		['games', ['server']],
		['server', ['games', 'ui']]
	])('src/lib/%s/ may not import from %j, the routes or loose files', (layer, others) => {
		const wrong = [...others.map((other) => `#lib/${other}/a.js`), '../../routes/a.js', '#lib/a.js', '../a.js'];
		expect(forbidden(`lib/${layer}/a.ts`, wrong.map((name) => `import '${name}';`).join('\n'))).toEqual(wrong);
	});

	it('allows the right direction, packages, and names that only appear in comments and text', () => {
		const code = `
			// import a from '#lib/server/db.js';
			import b from '#lib/shared/types.js';
			import c from './c.js';
			import d from '#lib/ui/D.svelte';
			import t from '#lib/texts/index.js';
			import { onMount } from 'svelte';
			const e = "import a from '#lib/server/db.js'";`;
		expect(forbidden('lib/games/a.ts', code)).toEqual([]);
	});

	it('allows shared code no Node modules and no other packages', () => {
		const code = `import { z } from 'zod'; import fs from 'node:fs'; import { page } from '$app/state';`;
		expect(forbidden('lib/shared/a.ts', code)).toEqual(['node:fs', '$app/state']);
		expect(forbidden('lib/texts/a.ts', `import { getContext } from 'svelte'; ${code}`)).toEqual(['zod', 'node:fs', '$app/state']);
	});

	it('rejects a name put together at run time', () => {
		expect(() => forbidden('lib/games/a.ts', 'import(`#lib/${name}.js`);')).toThrow('plain text');
	});
});
