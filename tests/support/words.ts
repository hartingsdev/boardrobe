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
		// Measured before the interventions below: without hyphenation a word can make the element wider.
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

/** Words of a title that are on more than one line. Parts before and after a hyphen count separately. */
export const splitWords = (title: Locator): Promise<string[]> => inspect(title, 'split');

/**
 * Words of a title that are on two lines although they would fit on one undivided, or although the
 * hyphenation is not enough and the browser breaks at an arbitrary place without a hyphen.
 */
export const brokenWords = (title: Locator): Promise<string[]> => inspect(title, 'broken');

/** Lines a title needs more than the same text without boxes of its own and without hyphenation. */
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
 * The thicknesses of the lines under every piece of text of a title, including under the spaces: its own and that
 * of all elements around it. An element's line does not reach into boxes (inline-block) inside it. `[]` means no line.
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
 * How many rows of pixels are added under the pointer over the full width of the text without a gap: the thickness of
 * the line you see. The title must be on one line and have no descenders, because the line has gaps there.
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
