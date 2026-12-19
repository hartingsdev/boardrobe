import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';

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

/**
 * Die Stärken der Linien unter jedem Textstück eines Titels, auch unter den Leerzeichen: die eigene und die aller
 * Elemente darum herum. Die eines Elements reicht nicht in Kästen (inline-block) darin. `[]` heißt ohne Linie.
 */
export const underlines = (title: Locator): Promise<{ text: string; lines: string[] }[]> =>
	title.evaluate((node: HTMLElement) => {
		const found: { text: string; lines: string[] }[] = [];
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const text = walker.currentNode as Text;
			if (!text.data) continue;
			const lines: string[] = [];
			for (let item = text.parentElement!; ; item = item.parentElement!) {
				const { textDecorationLine, textDecorationThickness, display } = getComputedStyle(item);
				if (textDecorationLine.includes('underline')) lines.push(textDecorationThickness);
				if (item === node || display.startsWith('inline-')) break;
			}
			found.push({ text: text.data, lines });
		}
		return found;
	});

/**
 * Wie viele Pixelreihen unter dem Mauszeiger auf der ganzen Breite des Textes ohne Lücke dazukommen: die Stärke der
 * Linie, die man sieht. Der Titel muss in einer Zeile stehen und darf keine Unterlängen haben, denn dort hat sie Lücken.
 */
export async function lineOnHover(page: Page, title: Locator): Promise<number> {
	const box = await title.evaluate((node) => {
		const range = document.createRange();
		range.selectNodeContents(node);
		const { left, right } = range.getBoundingClientRect();
		return { left: left - node.getBoundingClientRect().left, width: right - left };
	});
	const pixels = async () => sharp(await title.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	await page.mouse.move(0, 0);
	const before = await pixels();
	await title.hover();
	const after = await pixels();
	const { width, height, channels } = after.info;
	const first = Math.ceil(box.left) + 1;
	const last = Math.floor(box.left + box.width) - 2;
	let rows = 0;
	for (let y = 0; y < height; y++) {
		let whole = true;
		for (let x = first; x <= last && whole; x++) {
			const at = (y * width + x) * channels;
			whole = [0, 1, 2].some((channel) => Math.abs(after.data[at + channel] - before.data[at + channel]) > 40);
		}
		if (whole) rows++;
	}
	return rows;
}
