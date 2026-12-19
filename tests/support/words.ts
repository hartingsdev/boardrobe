import type { Locator } from '@playwright/test';

const inspect = (title: Locator, which: 'split' | 'broken'): Promise<string[]> =>
	title.evaluate((node: HTMLElement, which) => {
		const words: { word: string; range: Range }[] = [];
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const text = walker.currentNode as Text;
			for (const { 0: word, index } of text.data.matchAll(/[^\s-]+/g)) {
				const range = document.createRange();
				range.setStart(text, index);
				range.setEnd(text, index + word.length);
				words.push({ word, range });
			}
		}
		const split = words.filter(({ range }) => new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1);
		if (which === 'split') return split.map(({ word }) => word);
		// Vor den Eingriffen unten gemessen: Ohne Trennung kann ein Wort das Element breiter machen.
		const edge = node.getBoundingClientRect().right - parseFloat(getComputedStyle(node).paddingRight) + 0.1;
		const before = node.style.cssText;
		const sticksOut = ({ range }: { range: Range }) => range.getBoundingClientRect().right > edge;
		node.style.overflowWrap = 'normal';
		const unhyphenated = split.filter(sticksOut);
		for (const item of [node, ...node.querySelectorAll<HTMLElement>('*')]) item.style.hyphens = 'none';
		const needless = split.filter((item) => !sticksOut(item));
		for (const item of node.querySelectorAll<HTMLElement>('*')) item.style.hyphens = '';
		node.style.cssText = before;
		return [...new Set([...unhyphenated, ...needless])].map(({ word }) => word);
	}, which);

/** Wörter eines Titels, die auf mehr als einer Zeile stehen. Teile vor und nach einem Bindestrich zählen einzeln. */
export const splitWords = (title: Locator): Promise<string[]> => inspect(title, 'split');

/**
 * Wörter eines Titels, die auf zwei Zeilen stehen, obwohl sie ungeteilt in eine passten oder obwohl die
 * Silbentrennung nicht reicht und der Browser ohne Trennstrich an beliebiger Stelle bricht.
 */
export const brokenWords = (title: Locator): Promise<string[]> => inspect(title, 'broken');

/** Zeilen, die ein Titel mehr braucht als derselbe Text ohne eigene Kästen und ohne Silbentrennung. */
export const extraLines = (title: Locator): Promise<number> =>
	title.evaluate((node: HTMLElement) => {
		const lines = () => Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight));
		const inner = [...node.querySelectorAll<HTMLElement>('*')];
		const actual = lines();
		for (const item of [node, ...inner]) item.style.hyphens = 'none';
		for (const item of inner) item.style.display = 'inline';
		const plain = lines();
		for (const item of [node, ...inner]) item.style.hyphens = item.style.display = '';
		return actual - plain;
	});

/** Wörter eines Titels ohne Unterstreichung. Die eines Elements reicht nicht in Kästen (inline-block) darin. */
export const wordsWithoutUnderline = (title: Locator): Promise<string[]> =>
	title.evaluate((node: HTMLElement) => {
		const bare: string[] = [];
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const text = walker.currentNode as Text;
			if (!text.data.trim()) continue;
			for (let item = text.parentElement!; ; item = item.parentElement!) {
				const { textDecorationLine, display } = getComputedStyle(item);
				if (textDecorationLine.includes('underline')) break;
				if (item === node || display.startsWith('inline-')) {
					bare.push(text.data);
					break;
				}
			}
		}
		return bare;
	});
