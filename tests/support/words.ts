import type { Locator } from '@playwright/test';

/**
 * Wörter eines Titels, die auf zwei Zeilen stehen, obwohl sie ungeteilt in eine passten oder obwohl die
 * Silbentrennung nicht reicht und der Browser ohne Trennstrich an beliebiger Stelle bricht.
 */
export const brokenWords = (title: Locator): Promise<string[]> =>
	title.evaluate((node: HTMLElement) => {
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
		const edge = () => {
			const box = node.getBoundingClientRect();
			return box.right - parseFloat(getComputedStyle(node).paddingRight) + 1;
		};
		const split = words.filter(({ range }) => new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1);
		const before = node.style.cssText;
		const sticksOut = ({ range }: { range: Range }) => range.getBoundingClientRect().right > edge();
		node.style.overflowWrap = 'normal';
		const unhyphenated = split.filter(sticksOut);
		for (const item of [node, ...node.querySelectorAll<HTMLElement>('*')]) item.style.hyphens = 'none';
		const needless = split.filter((item) => !sticksOut(item));
		for (const item of node.querySelectorAll<HTMLElement>('*')) item.style.hyphens = '';
		node.style.cssText = before;
		return [...new Set([...unhyphenated, ...needless])].map(({ word }) => word);
	});
