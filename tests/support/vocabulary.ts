// The words a page may show in German: those of the German catalogue and whatever a test has entered itself. Everything
// else is left over from another language, wherever it comes from: the catalogue, a component, the server or SvelteKit.
import { readdirSync, readFileSync } from 'node:fs';
import { parseSync } from 'vite';

interface Node {
	type?: string;
	[key: string]: unknown;
}

/** All texts in a module, without names, keys, imports and what is only compared. */
function texts(value: unknown, found: string[]): void {
	if (Array.isArray(value)) return value.forEach((entry) => texts(entry, found));
	if (typeof value !== 'object' || value === null) return;
	const node = value as Node;
	if (node.type === 'Literal' && typeof node.value === 'string') found.push(node.value);
	if (node.type === 'TemplateElement') found.push((node.value as { cooked: string }).cooked);
	if (node.type === 'ImportDeclaration' || node.type?.startsWith('TS')) return;
	if (node.type === 'BinaryExpression' && /^[!=]==$/.test(String(node.operator))) return;
	for (const [name, child] of Object.entries(node)) {
		if (name === 'key' && node.type === 'Property' && !node.computed) continue;
		texts(child, found);
	}
}

/** The words of a text in lower case; a number with letters behind it is none. */
export const wordsOf = (text: string): string[] => text.toLowerCase().match(/\p{L}[\p{L}\p{M}’-]*/gu) ?? [];

const months = Array.from({ length: 12 }, (_, month) =>
	(['long', 'short'] as const).map((style) => new Intl.DateTimeFormat('de', { month: style, day: 'numeric' }).format(new Date(2026, month, 1)))
);

/** Every word of the German catalogue, with the months, which come from `Intl`. */
export function germanWords(): Set<string> {
	const folder = new URL('../../src/lib/texts/de/', import.meta.url);
	const found: string[] = months.flat();
	for (const file of readdirSync(folder)) texts(parseSync(file, readFileSync(new URL(file, folder), 'utf8')).program, found);
	return new Set(found.flatMap(wordsOf));
}
