// The shelf with a gap between the boxes, for a page that is not there. Pure logic, also runs in the browser.
//
// The result goes onto the page as raw SVG and is a constant: no random numbers and nothing from a game. Links to a
// shelf that do not work must all give the same answer, byte for byte.
import { MEEPLE } from '#lib/games/scenes.js';
import { PALETTES } from '#lib/games/poster.js';

type Mark = 'bands' | 'sun' | 'diamond' | 'pips' | 'meeple' | 'checks';
type Base = 'sky' | 'middle' | 'accent';

/** Broad, and with a lid that shows: that tells a box from a book. */
interface Box {
	width: number;
	height: number;
	/** Position in `PALETTES`. */
	palette: number;
	base: Base;
}
type Standing = Box & { mark: Mark };

/** Half of the gap in the middle. */
export const GAP = 70;
/** The drawing reaches this far to both sides, enough for a wide and low window. */
export const REACH = 3000;
/** Where the boxes of the upper row stand, and those of the lower one, which the window cuts off. */
export const FLOOR = 206;
const LOWER_FLOOR = 440;

const ROW: readonly (Standing | readonly Box[])[] = [
	[
		{ width: 132, height: 44, palette: 1, base: 'middle' },
		{ width: 120, height: 32, palette: 0, base: 'sky' },
		{ width: 126, height: 40, palette: 2, base: 'sky' },
		{ width: 98, height: 30, palette: 5, base: 'middle' }
	],
	{ width: 142, height: 142, palette: 4, base: 'sky', mark: 'sun' },
	{ width: 88, height: 122, palette: 3, base: 'middle', mark: 'bands' },
	{ width: 150, height: 158, palette: 5, base: 'sky', mark: 'meeple' },
	[
		{ width: 140, height: 50, palette: 7, base: 'middle' },
		{ width: 128, height: 38, palette: 4, base: 'accent' },
		{ width: 112, height: 44, palette: 1, base: 'sky' }
	],
	{ width: 136, height: 134, palette: 0, base: 'accent', mark: 'pips' },
	{ width: 96, height: 156, palette: 6, base: 'middle', mark: 'diamond' },
	{ width: 144, height: 126, palette: 1, base: 'sky', mark: 'checks' },
	[
		{ width: 136, height: 46, palette: 0, base: 'middle' },
		{ width: 126, height: 36, palette: 5, base: 'sky' },
		{ width: 130, height: 34, palette: 6, base: 'accent' },
		{ width: 104, height: 38, palette: 3, base: 'middle' }
	],
	{ width: 138, height: 150, palette: 7, base: 'sky', mark: 'meeple' },
	{ width: 118, height: 168, palette: 0, base: 'sky', mark: 'sun' }
];
/** It has lost its neighbour and leans to the other side. */
const LEANING: Standing = { width: 80, height: 158, palette: 3, base: 'middle', mark: 'diamond' };
const ANGLE = 9;

const round = (value: number) => Number(value.toFixed(1));
const rect = (x: number, y: number, width: number, height: number, fill: string, corner = 0) =>
	`<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" fill="${fill}"${corner ? ` rx="${corner}"` : ''}/>`;
const circle = (x: number, y: number, radius: number, fill: string) =>
	`<circle cx="${round(x)}" cy="${round(y)}" r="${round(radius)}" fill="${fill}"/>`;

/** What is printed on the lid, `width` wide and `height` high. */
const MARKS: Record<Mark, (width: number, height: number, color: string, second: string) => string> = {
	bands: (width, height, color, second) => rect(0, height * 0.2, width, 16, color) + rect(0, height * 0.2 + 22, width, 6, second),
	sun: (width, height, color, second) =>
		circle(width / 2, height * 0.42, width * 0.28, color) + rect(0, height - 34, width, 12, second),
	diamond: (width, height, color) => {
		const half = width * 0.38;
		return `<path d="M${round(width / 2)} ${round(height / 2 - half)}l${round(half)} ${round(half)}l${round(-half)} ${round(half)}l${round(-half)} ${round(-half)}z" fill="${color}"/>`;
	},
	pips: (width, height, color) =>
		[[0.26, -1], [0.74, -1], [0.5, 0], [0.26, 1], [0.74, 1]]
			.map(([x, y]) => circle(width * x, height / 2 + y * width * 0.24, width * 0.1, color))
			.join(''),
	meeple: (width, height, color, second) =>
		`<path transform="translate(${round(width / 2 - 36)} ${round(height * 0.14)}) scale(3)" d="${MEEPLE}" fill="${color}"/>` +
		rect(0, height - 30, width, 8, second),
	checks: (width, height, color, second) =>
		[0, 1, 2, 3, 4, 5].map((index) => {
			const side = width / 3;
			return rect((index % 3) * side, height / 2 - side * (index < 3 ? 1 : 0), side, side, index % 2 ? color : second);
		}).join('')
};

/** How much of the side of a standing box shows: that of the lid and, set back a little, that of the box in it. */
const LID = 11;
const INSIDE = 10;
const LID_SHADE = '#0003';
const INSIDE_SHADE = '#0006';

/** The picture on the lid to the front, the side to the right. Stands on 0, begins at `x`. */
function standing(x: number, { width, height, palette, base, mark }: Standing): string {
	const colors = PALETTES[palette];
	const front = width - LID - INSIDE;
	const color = base === 'accent' ? colors.light : colors.accent;
	return (
		`<g transform="translate(${round(x)} ${-height})">` +
		[colors[base], INSIDE_SHADE].map((fill) => rect(front, 5, LID + INSIDE, height - 5, fill, 2)).join('') +
		rect(0, 0, front + LID, height, colors[base], 3) +
		MARKS[mark](front, height, color, base === 'middle' ? colors.light : colors.middle) +
		rect(front, 0, LID, height, LID_SHADE) +
		'</g>'
	);
}

/** Boxes lying on top of each other, each with the lid on top. */
function pile(x: number, boxes: readonly Box[]): string {
	const widest = Math.max(...boxes.map(({ width }) => width));
	let y = 0;
	return boxes
		.map(({ width, height, palette, base }, index) => {
			const colors = PALETTES[palette];
			const left = x + (widest - width) / 2 + [0, 4, -3][index % 3] * (width < widest ? 1 : 0);
			const lid = height * 0.62;
			y -= height;
			return (
				[colors[base], INSIDE_SHADE].map((fill) => rect(left + 5, y + lid - 3, width - 10, height - lid + 3, fill, 2)).join('') +
				rect(left, y, width, lid, colors[base], 3) +
				rect(left + 12, y, 9, lid, base === 'accent' ? colors.light : colors.accent) +
				circle(left + width - 18, y + lid / 2, lid * 0.24, colors.light)
			);
		})
		.join('');
}

const widthOf = (item: Standing | readonly Box[]) => ('mark' in item ? item.width : Math.max(...item.map(({ width }) => width)));

/** Everything on the shelf except the boards and the one standing in the gap. */
function draw(): string {
	let end = 0;
	const row = ROW.map((item, index) => {
		const x = end;
		end += widthOf(item) + (index % 4 === 3 ? 7 : 2);
		return 'mark' in item ? standing(x, item) : pile(x, item);
	}).join('');
	const angle = (ANGLE * Math.PI) / 180;
	const foot = -GAP - LEANING.width * Math.cos(angle);
	// Its upper corner touches the last box to its left.
	const left = foot - LEANING.height * Math.sin(angle);
	const at = (x: number, floor: number) => `<use href="#shelf-row" x="${round(x)}" y="${floor}"/>`;
	let uses = '';
	for (let x = GAP; x < REACH; x += end) uses += at(x, FLOOR);
	for (let x = left - end; x > -REACH - end; x -= end) uses += at(x, FLOOR);
	// Shifted, so that no box stands above the same one.
	for (let x = -REACH - end * 0.4; x < REACH; x += end) uses += at(x, LOWER_FLOOR);
	return (
		`<defs><g id="shelf-row">${row}</g></defs>${uses}` +
		`<g transform="translate(${round(foot)} ${FLOOR}) rotate(${-ANGLE})">${standing(0, LEANING)}</g>` +
		// The shadow below the board.
		rect(-REACH, FLOOR + 14, 2 * REACH, 7, LID_SHADE)
	);
}

export const SHELF_BOXES = draw();
