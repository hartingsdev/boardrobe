import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse as parseSvelte } from 'svelte/compiler';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';

// Every text of the interface belongs in the catalogue (src/lib/texts/). This test reads the code of the interface and
// reports what looks like a text for people: words in the markup, attributes that are shown or read out, and strings and
// templates with a capital letter or several words. It cannot tell a text from a technical value for certain: a single
// word in lower case counts only where it is clearly shown (in the markup, in an attribute of SHOWN, in a message, between
// the entries of a list) and passes everywhere else in a script. Everything technical it reports by mistake belongs in
// ALLOWED. What it misses, tests/e2e/german.spec.ts may still find: there, every word on a page has to be German.

/** What may stay outside the catalogue, per file or everywhere, each with its reason. */
const ALLOWED: { file?: string; texts: (string | RegExp)[]; reason: string }[] = [
	{ texts: ['Boardrobe', 'BoardGameGeek'], reason: 'names, the same in every language' },
	{ texts: [/^<(?:svg|rect|circle|ellipse|html) /], reason: 'markup without a text of its own' },
	{ texts: [/^private, /, 'Accept-Language, Cookie', '(prefers-reduced-motion: reduce)', 'select, button', /^color-mix\(/], reason: 'headers and CSS' },
	{ file: 'hooks.server.ts', texts: ['Unknown'], reason: 'name of an error in the log' },
	{ file: 'routes/+error.svelte', texts: ['Not Found', 'Internal Error'], reason: 'what SvelteKit says itself, replaced there' },
	{ file: 'lib/games/poster.ts', texts: ['push your luck', 'game of chance'], reason: 'tags that people may have entered, compared to choose a motif' },
	{ file: 'lib/shared/dates.ts', texts: ['Europe/Berlin'], reason: 'time zone' },
	{ file: 'lib/shared/poster-source.ts', texts: [/./], reason: 'names of the colours for the descriptions of the MCP tools' },
	{ file: 'lib/ui/early-submit.ts', texts: [/early/], reason: 'warnings in the console' },
	{ file: 'routes/(app)/more/access/+page.svelte', texts: [/^claude mcp add /, /^codex mcp add /, 'Authorization: Bearer {}'], reason: 'commands and a header to copy' }
];

const src = fileURLToPath(new URL('../../src/', import.meta.url));

/** Attributes whose value people see or hear. Everything else in the markup is technical (`class`, `href`, `d` …). */
const SHOWN = /^(?:label|title|text|hint|alt|placeholder|description|question|submitLabel|intro|noun|heading|aria-label|aria-placeholder|aria-description|aria-roledescription|aria-valuetext)$/;
/** Functions that show what they are given. */
const SAYS = /^(?:showToast|showProblem|alert|confirm)$|\.join$/;
/** `<meta>` with these names is for the browser, any other is for people. */
const FOR_BROWSER = /^(?:viewport|color-scheme|theme-color)$/;
/** Error of a programmer or a line in the log: in English for everybody. */
const INTERNAL = /^(?:Error|TypeError|RangeError|console\..*|Symbol)$/;

interface Node {
	type?: string;
	[key: string]: unknown;
}

const isWord = (text: string) => /\p{L}{2}/u.test(text);
/** A string in a script that reads like a text: it starts with a capital letter or has several words. */
const looksWritten = (text: string) => /^\s*[“‘(]?\p{Lu}\p{Ll}/u.test(text) || /\p{L}{2,}[,:]? \p{L}{2,}/u.test(text) || /[“”’…]/u.test(text);

/** The texts in a file, as they are written; `{}` stands for a value in a template. */
function textsIn(file: string, source: string): string[] {
	const found: string[] = [];
	const add = (text: string, matches: (text: string) => boolean) => {
		const clean = text.replace(/\s+/gu, ' ').trim();
		if (matches(clean)) found.push(clean);
	};
	/** `shown`: whether the string is the value of an attribute people see, where a single word counts. */
	const visit = (value: unknown, shown = false): void => {
		if (Array.isArray(value)) return value.forEach((entry) => visit(entry, shown));
		if (typeof value !== 'object' || value === null) return;
		const node = value as Node;
		const matches = shown ? isWord : looksWritten;
		switch (node.type) {
			case 'Text':
				return add(String(node.data), isWord);
			case 'Attribute':
				if (Array.isArray(node.value)) {
					// Only the plain parts are texts here; what is inside `{…}` is code.
					for (const part of node.value as Node[]) {
						if (part.type !== 'Text') visit(part.expression, SHOWN.test(String(node.name)));
						else if (SHOWN.test(String(node.name))) add(String(part.data), isWord);
					}
					return;
				}
				return visit((node.value as Node).expression, SHOWN.test(String(node.name)));
			case 'ExpressionTag':
				// Directly in the markup; those in attributes come from `Attribute` above.
				return visit(node.expression, true);
			case 'Component':
				// A component may show anything it is given, so here every plain attribute that reads like a text counts.
				for (const { type, name, value } of node.attributes as Node[]) {
					if (type !== 'Attribute' || SHOWN.test(String(name)) || !Array.isArray(value)) continue;
					for (const part of value as Node[]) if (part.type === 'Text') add(String(part.data), looksWritten);
				}
				break;
			case 'RegularElement': {
				const attributes = node.attributes as Node[];
				const plain = (wanted: string) => {
					const value = attributes.find(({ name }) => name === wanted)?.value;
					return Array.isArray(value) ? (value as Node[]).map(({ data }) => data ?? '').join('') : '';
				};
				if (node.name === 'meta' && !FOR_BROWSER.test(plain('name'))) add(plain('content'), isWord);
				break;
			}
			case 'Literal':
				if (typeof node.value === 'string') add(node.value, matches);
				return;
			case 'TemplateLiteral': {
				const parts = (node.quasis as { value: { cooked: string } }[]).map(({ value }) => value.cooked);
				add(parts.join('{}'), matches);
				return visit(node.expressions);
			}
			case 'ImportDeclaration':
			case 'ImportExpression':
			case 'ExportNamedDeclaration':
			case 'ExportAllDeclaration':
				// Not the name of the module.
				return visit(node.declaration);
			case 'StyleDirective':
				return visit(([node.value].flat() as Node[]).map((part) => part?.expression));
			case 'BinaryExpression':
				// Compared, not shown.
				if (/^[!=]==?$/.test(String(node.operator))) return;
				break;
			case 'NewExpression':
			case 'CallExpression': {
				const callee = node.callee as Node & { name?: string; object?: { name?: string }; property?: { name?: string } };
				const name = callee.name ?? `${callee.object?.name}.${callee.property?.name}`;
				if (INTERNAL.test(name)) return;
				visit(callee);
				return visit(node.arguments, SAYS.test(name));
			}
			case 'StyleSheet':
			case 'Comment':
				return;
			default:
				// Types are not texts.
				if (node.type?.startsWith('TS') && !/^TS(?:As|Satisfies|NonNull)/.test(node.type)) return;
		}
		for (const [name, child] of Object.entries(node)) if (name !== 'comments' && name !== 'css') visit(child, shown);
	};
	if (file.endsWith('.svelte')) visit(parseSvelte(source, { modern: true }));
	else visit(parseSync(file, source).program);
	return found;
}

const leftovers = (file: string, source: string) =>
	textsIn(file, source).filter(
		(text) =>
			!ALLOWED.some(
				({ file: only, texts }) =>
					(only === undefined || only === file) &&
					texts.some((allowed) => (typeof allowed === 'string' ? allowed === text : allowed.test(text)))
			)
	);

/** The interface; REST, MCP, the export and the log are English and stay as they are. */
const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
	.filter((name) => /\.(?:ts|svelte)$/.test(name))
	.filter((name) => /^(?:lib\/(?:ui|games|shared)|routes)\//.test(name) || /^(?:hooks\.server|lib\/server\/(?:pages|label-actions|language))\.ts$/.test(name))
	.filter((name) => !/^routes\/(?:api|mcp|healthz|\.well-known)\//.test(name));

describe('texts outside the catalogue', () => {
	it.each(files)('%s has none', (file) => {
		expect(leftovers(file, readFileSync(src + file, 'utf8'))).toEqual([]);
	});
});

describe('the search itself', () => {
	it.each([
		['<p>Saved</p>', 'Saved'],
		['<p>saved</p>', 'saved'],
		['<p>{count} games</p>', 'games'],
		['<Field label="name" />', 'name'],
		['<Field label={open ? "yes" : t.no} />', 'yes'],
		['<button aria-label="Remove {name}">×</button>', 'Remove'],
		['<p>{count === 1 ? "1 game left" : t.more}</p>', '1 game left'],
		['<Field label={`${count} left`} />', '{} left'],
		['<script lang="ts">\n\tconst message = "Saved.";\n</script>', 'Saved.'],
		['<script lang="ts">\n\tshowToast(`“${name}” is gone`);\n</script>', '“{}” is gone'],
		['{#snippet title()}Games{/snippet}', 'Games'],
		['<p>{open ? "game" : t.games}</p>', 'game'],
		['<p>{`${n} min`}</p>', '{} min'],
		['<script lang="ts">\n\tshowToast("saved.");\n</script>', 'saved.'],
		['<p>{names.join(" and ")}</p>', 'and'],
		['<PageBar heading="Games" />', 'Games'],
		['<Panel caption="All games" />', 'All games'],
		['<div aria-placeholder="name"></div>', 'name'],
		['<svelte:head><meta name="description" content="games" /></svelte:head>', 'games']
	])('finds the text in %s', (source, text) => {
		expect(leftovers('routes/a.svelte', source)).toEqual([text]);
	});

	it('finds a text in a module', () => {
		expect(leftovers('lib/games/a.ts', `export const day = (n: number) => (n === 0 ? 'Today' : \`\${n} days ago\`);`)).toEqual(['Today', '{} days ago']);
	});

	it.each([
		'<p class="hint wide" id="name">{t.common.name}</p>',
		'<Field label={t.common.name} name="title" type="text" />',
		'<Field label={kind === "Tag" ? t.a : t.b} />',
		'<script lang="ts">\n\timport { a } from "#lib/a.js";\n\t// A comment\n\ttype A = "One" | "Two";\n\tthrow new Error("Not below the layout.");\n</script>',
		'<p>{name} – {year}</p>',
		'<p>{kind === "tag" ? t.a : t.b}{names.join(", ")}</p>',
		'<Button variant="primary" href="/games" />',
		'<svelte:head><meta name="viewport" content="width=device-width" /></svelte:head>',
		'<style>p { color: red; }</style>'
	])('lets %s pass', (source) => {
		expect(leftovers('routes/a.svelte', source)).toEqual([]);
	});

	it('needs every exception it allows', () => {
		const all = files.map((file) => ({ file, texts: textsIn(file, readFileSync(src + file, 'utf8')) }));
		for (const { file: only, texts: allowed } of ALLOWED) {
			const seen = all.filter(({ file }) => only === undefined || only === file).flatMap(({ texts }) => texts);
			for (const one of allowed) {
				expect(seen.some((text) => (typeof one === 'string' ? one === text : one.test(text))), String(one)).toBe(true);
			}
		}
	});
});

describe('errors', () => {
	/** Filters, ids and rows that only programs send: these errors have an English message and no code. */
	const ENGLISH_ONLY = ['api.ts', 'domain/import.ts'];
	const server = readdirSync(`${src}lib/server`, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'));

	it('have a code wherever the interface can show them', () => {
		const withText = server.filter((name) =>
			/new DomainError\(\s*'\w+',\s*['"`]/.test(readFileSync(`${src}lib/server/${name}`, 'utf8'))
		);
		expect(withText.sort()).toEqual(ENGLISH_ONLY);
	});
});

it('only src/lib/texts/formats.ts formats for people', () => {
	/** Technical: the day in Berlin, the time of day for the backup. */
	const technical = ['lib/server/backup-schedule.ts', 'lib/shared/dates.ts'];
	const all = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(?:ts|svelte)$/.test(name));
	const found = all.filter((name) => /\bIntl\.\w+Format\(|\bIntl\.Collator\(|\.toLocale(?:Date|Time)?String\(|\.localeCompare\(/.test(readFileSync(src + name, 'utf8')));
	expect(found.sort()).toEqual([...technical, 'lib/texts/formats.ts'].sort());
});
