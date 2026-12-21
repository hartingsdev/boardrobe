// The 21 drawn scenes of the posters, each 300 x 400. Pure logic, also runs in the browser.
//
// The result goes onto the page as raw SVG. So only fixed values, numbers and the colours of a palette
// may go in here, never text from a game. What looks random (stars, bubbles, tiles) comes from
// `random` and is always the same for the same game; the order of the calls is therefore part of
// the picture.
import type { Palette } from '#lib/games/poster.js';
import type { MotifName } from '#lib/shared/types.js';

/** Returns the next number from 0 to below 1 on each call. */
export type Random = () => number;

type Point = [x: number, y: number];

interface Style {
	opacity?: number;
	/** Rounded ends of a line. */
	round?: boolean;
	/** Rounded corners of a line. */
	roundJoin?: boolean;
	dash?: string;
}

const WIDTH = 300;
const HEIGHT = 400;
/** Semi-transparent black for the far side of a body. */
const SHADE = '#0003';
const SOFT_SHADE = '#0002';

const attributes = ({ opacity, round, roundJoin, dash }: Style): string =>
	(opacity === undefined ? '' : ` opacity="${opacity}"`) +
	(round ? ' stroke-linecap="round"' : '') +
	(roundJoin ? ' stroke-linejoin="round"' : '') +
	(dash ? ` stroke-dasharray="${dash}"` : '');

const circle = (x: number, y: number, radius: number, fill: string, style: Style = {}): string =>
	`<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}"${attributes(style)}/>`;

const ellipse = (x: number, y: number, radiusX: number, radiusY: number, fill: string): string =>
	`<ellipse cx="${x}" cy="${y}" rx="${radiusX}" ry="${radiusY}" fill="${fill}"/>`;

const rect = (
	x: number,
	y: number,
	width: number,
	height: number,
	fill: string,
	radius = 0,
	style: Style = {}
): string =>
	`<rect x="${x}" y="${y}" width="${width}" height="${height}"${radius ? ` rx="${radius}"` : ''} fill="${fill}"${attributes(style)}/>`;

const shape = (d: string, fill: string, style: Style = {}): string =>
	`<path d="${d}" fill="${fill}"${attributes(style)}/>`;

const line = (d: string, color: string, width: number, style: Style = {}): string =>
	`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${attributes(style)}/>`;

const times = (count: number, draw: (index: number) => string): string =>
	Array.from({ length: count }, (_, index) => draw(index)).join('');

const each = <T>(items: readonly T[], draw: (item: T, index: number) => string): string =>
	items.map(draw).join('');

/** Rotates around the point `x`, `y`. */
const rotated = (angle: number, x: number, y: number, content: string): string =>
	`<g transform="rotate(${angle} ${x} ${y})">${content}</g>`;

/** Puts a shape drawn around the origin in its place. */
const placed = (x: number, y: number, content: string, scale = 1, angle = 0): string =>
	`<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${content}</g>`;

/** A whole number from 0 to below `limit`. */
const below = (random: Random, limit: number): number => Math.floor(random() * limit);

const stars = (random: Random, fill: string, count: number, height = HEIGHT): string =>
	times(count, () => {
		const x = below(random, WIDTH);
		const y = below(random, height);
		return circle(x, y, Number((1 + random() * 2.4).toFixed(1)), fill);
	});

/** A wavy landscape from the height `y` down to the bottom edge. */
const hills = (y: number, height: number, fill: string, shift = 0): string =>
	shape(
		`M0 ${y}C${60 + shift} ${y - height} ${110 + shift} ${y - height} 160 ${y - height * 0.3}` +
			`S260 ${y + height * 0.4} 300 ${y - height * 0.5}V400H0z`,
		fill
	);

const fir = (x: number, y: number, scale: number, fill: string, shade: string): string =>
	placed(
		x,
		y,
		shape('M0-70L22-30H10L30 0H-30L-10-30H-22z', fill) +
			shape('M0-70L22-30H10L30 0H0z', shade) +
			rect(-4, 0, 8, 14, shade),
		scale
	);

const pawn = (fill: string, shade: string): string =>
	shape('M0-96a21 21 0 0 1 13 38Q18-24 36 0H-36Q-18-24-13-58A21 21 0 0 1 0-96z', fill) +
	shape('M0-96a21 21 0 0 1 13 38Q18-24 36 0H6Q8-40 0-58z', shade);

/** The pips of a die for 1 to 6. */
const PIPS: Record<number, Point[]> = {
	1: [[0, 0]],
	2: [[-18, -18], [18, 18]],
	3: [[-18, -18], [0, 0], [18, 18]],
	4: [[-18, -18], [18, -18], [-18, 18], [18, 18]],
	5: [[-18, -18], [18, -18], [0, 0], [-18, 18], [18, 18]],
	6: [[-18, -20], [18, -20], [-18, 0], [18, 0], [-18, 20], [18, 20]]
};
const die = (value: number, fill: string, pip: string): string =>
	rect(-38, -38, 76, 76, fill, 15) + each(PIPS[value], ([x, y]) => circle(x, y, 7.5, pip));

type Scene = (random: Random, palette: Palette) => string;

const mountains: Scene = (random, { accent, middle, dark, light }) => {
	const firs: Point[] = [[22, 372], [62, 352], [104, 384], [250, 350], [284, 388], [146, 398]];
	return (
		circle(150 + random() * 90, 110, 52, accent) +
		shape('M-20 300L90 120L200 300z', middle) +
		shape('M90 120L126 179L104 170L88 190L70 172L54 179z', light) +
		shape('M110 310L220 160L330 310z', dark) +
		shape('M220 160L248 198L226 192L212 206L194 196z', light) +
		hills(320, 44, middle, 10) +
		shape('M190 400C150 360 240 345 200 312C260 345 220 365 270 400z', light) +
		each(firs, ([x, y]) => fir(x, y, 0.8 + random() * 0.4, dark, SHADE))
	);
};

const bird: Scene = (_random, { accent, middle, dark, light }) => {
	const leaves: { at: Point; angle: number }[] = [
		{ at: [60, 312], angle: 30 },
		{ at: [120, 312], angle: -20 },
		{ at: [245, 228], angle: 70 },
		{ at: [262, 262], angle: 20 },
		{ at: [215, 276], angle: -50 }
	];
	const tail = shape('M76 292L40 372L74 356L92 300z', dark);
	const body = shape(
		'M70 260C70 190 120 150 176 150C214 150 232 178 228 208C222 268 160 312 100 304C78 300 70 284 70 260z',
		accent
	);
	const wing =
		shape('M84 262C90 214 134 196 172 206C170 256 130 290 92 288z', dark) +
		shape('M96 264C104 236 130 224 156 228C150 254 124 272 100 274z', middle);
	const beak = shape('M224 176L268 190L226 204z', light);
	const eye = circle(200, 180, 10, light) + circle(202, 180, 5, dark);
	return (
		circle(70, 86, 38, light) +
		line('M-10 330C80 300 200 330 310 270', dark, 12) +
		line('M210 305Q240 260 250 220', dark, 8) +
		each(leaves, ({ at: [x, y], angle }) =>
			rotated(angle, x, y, shape(`M${x} ${y}q18-34 0-60q-18 26 0 60z`, middle))
		) +
		tail +
		body +
		wing +
		beak +
		eye +
		line('M130 304L126 322M150 298L150 318', dark, 5)
	);
};

const planet: Scene = (random, { accent, middle, dark, light }) => {
	const tilt = Math.trunc(-25 + random() * 14);
	const rocket =
		shape('M66 262q22 22 22 60h-44q0-38 22-60z', light) +
		circle(66, 302, 8, middle) +
		shape('M44 310l-14 26h20zM88 310l14 26H82z', accent) +
		shape('M54 324h24l-12 40z', accent);
	return (
		stars(random, light, 34) +
		circle(160, 180, 86, middle) +
		shape('M160 94a86 86 0 0 1 0 172a110 110 0 0 0 0-172z', dark, { opacity: 0.45 }) +
		circle(126, 160, 16, dark, { opacity: 0.35 }) +
		circle(150, 220, 10, dark, { opacity: 0.35 }) +
		rotated(
			tilt,
			160,
			180,
			line('M78 162C10 176 10 206 160 206S310 176 242 162', accent, 15, { round: true })
		) +
		rotated(35, 66, 320, rocket)
	);
};

const mars: Scene = (random, { sky, accent, middle, dark, light }) => {
	const domes = [
		{ x: 84, y: 238, size: 34 },
		{ x: 160, y: 214, size: 48 },
		{ x: 222, y: 238, size: 28 }
	];
	return (
		stars(random, light, 24, 200) +
		circle(230, 78, 24, light) +
		circle(222, 72, 5, sky, { opacity: 0.4 }) +
		circle(150, 420, 230, accent) +
		circle(60, 300, 17, dark, { opacity: 0.22 }) +
		circle(246, 330, 26, dark, { opacity: 0.22 }) +
		circle(120, 376, 20, dark, { opacity: 0.22 }) +
		each(
			domes,
			({ x, y, size }) =>
				shape(`M${x - size} ${y}a${size} ${size} 0 0 1 ${2 * size} 0z`, light, { opacity: 0.92 }) +
				shape(
					`M${x - size * 0.7} ${y}q${size * 0.2} ${-size * 0.6} ${size * 0.5} ${-size * 0.3}` +
						`q${size * 0.3} ${-size * 0.5} ${size * 0.9} ${size * 0.3}z`,
					middle
				) +
				line(`M${x} ${y - size}V${y}`, dark, 2, { opacity: 0.3 }) +
				rect(x - size - 4, y, 2 * size + 8, 8, dark, 3)
		)
	);
};

const tiles: Scene = (random, { accent, middle, dark, light }) => {
	const colors = [accent, middle, dark, light];
	const quarters = (d: string, fill: string) => times(4, (n) => rotated(n * 90, 0, 0, shape(d, fill)));
	const patterns: ((base: string, ornament: string) => string)[] = [
		(base, ornament) =>
			shape('M0-36Q8-8 36 0Q8 8 0 36Q-8 8-36 0Q-8-8 0-36z', ornament) + circle(0, 0, 6, base),
		(_base, ornament) =>
			quarters('M-36-36h28a28 28 0 0 1-28 28z', ornament) + circle(0, 0, 12, ornament),
		(_base, ornament) => quarters('M0 0Q-16-16 0-32Q16-16 0 0z', ornament),
		(base, ornament) =>
			shape('M0-34L34 0L0 34L-34 0z', ornament) + shape('M0-17L17 0L0 17L-17 0z', base)
	];
	return times(24, (index) => {
		const x = (index % 4) * 75 + 37.5;
		const y = Math.floor(index / 4) * 75 + 12.5;
		const pattern = patterns[below(random, 4)];
		const base = below(random, 4);
		// One of the three other colours, so that the pattern stands out.
		const ornament = (base + 1 + below(random, 3)) % 4;
		return placed(x, y, rect(-36, -36, 72, 72, colors[base], 5) + pattern(colors[base], colors[ornament]));
	});
};

const factory: Scene = (random, { accent, middle, dark, light }) => {
	const chimneys = [
		{ x: 58, y: 150, fill: dark },
		{ x: 118, y: 110, fill: accent },
		{ x: 178, y: 168, fill: dark }
	];
	const smoke = (x: number, y: number) =>
		times(4, (n) =>
			circle(x + 14 + n * 24 + random() * 10, y - 22 - n * 15 - random() * 8, 13 + n * 6, light, {
				opacity: 0.9
			})
		);
	return (
		circle(220, 110, 56, light) +
		each(
			chimneys,
			({ x, y, fill }) =>
				shape(`M${x - 13} 330L${x - 9} ${y}h18L${x + 13} 330z`, fill) +
				rect(x - 13, y - 7, 26, 12, light, 2) +
				smoke(x, y)
		) +
		shape('M0 260L50 226V260L100 226V260L150 226V260L200 226V260H300V400H0z', middle) +
		times(6, (i) => rect(16 + i * 48, 282, 26, 32, accent, 2)) +
		rect(0, 340, 300, 60, dark) +
		times(9, (i) => rect(i * 36 - 6, 352, 22, 7, light, 2))
	);
};

const castle: Scene = (random, { accent, middle, dark, light }) => {
	const roofs = random() > 0.5;
	const tower = (x: number, width: number, y: number, fill: string) => {
		const wide = width > 80;
		const wall = rect(x, y, width, HEIGHT - y, fill);
		if (roofs) {
			const top = y - width * (wide ? 0.5 : 1.15);
			return wall + shape(`M${x - 7} ${y}L${x + width / 2} ${top}L${x + width + 7} ${y}z`, wide ? middle : accent);
		}
		const battlements = times(3, (i) =>
			rect(x - 4 + (i * (width + 8)) / 2.6, y - 14, (width + 8) / 4.4, 18, fill)
		);
		return wall + battlements + rect(x - 4, y, width + 8, 10, fill);
	};
	const windows: { at: Point; fill: string }[] = [
		{ at: [94, 216], fill: accent },
		{ at: [214, 236], fill: accent },
		{ at: [147, 168], fill: dark },
		{ at: [120, 270], fill: dark },
		{ at: [174, 270], fill: dark }
	];
	return (
		circle(64 + random() * 30, 96, 32, light) +
		hills(300, 40, middle) +
		tower(76, 44, 190, dark) +
		tower(196, 44, 210, dark) +
		tower(104, 96, 236, light) +
		tower(130, 42, 140, light) +
		shape('M134 400v-72a18 18 0 0 1 36 0v72z', dark) +
		line('M151 128V70', dark, 5) +
		shape('M153 72l48 15l-48 16z', accent) +
		each(windows, ({ at: [x, y], fill }) => rect(x, y, 8, 22, fill, 4)) +
		hills(392, 44, middle, -20) +
		shape('M0 400C40 372 60 378 90 400z', accent)
	);
};

const island: Scene = (random, { accent, middle, dark, light }) => {
	const fields = [accent, middle, light, middle, accent, light, dark];
	const cells: Point[] = ([[0, -1], [1, -1], [-0.5, 0], [0.5, 0], [1.5, 0], [0, 1], [1, 1]] as Point[]).map(
		([column, row]) => [108 + column * 84, 196 + row * 73]
	);
	const hexagon = (x: number, y: number, size: number, fill: string) => {
		const [half, side] = [size / 2, size * 0.866];
		return shape(
			`M${x} ${y - size}l${side} ${half}v${size}l${-side} ${half}l${-side} ${-half}v${-size}z`,
			fill
		);
	};
	const forest = (fill: string) => shape('M-18 0L-5-28L4-10L10-20L20 0z', fill === light ? middle : light);
	const house = (fill: string) =>
		rect(-12, -10, 24, 18, fill === dark ? accent : dark) +
		shape('M-17-10L0-26L17-10z', fill === dark ? light : dark);

	const first = below(random, fields.length);
	const waves = times(9, (i) =>
		line(`M${(i % 3) * 110 - 30 + i * 9} ${40 + i * 42}q14-13 28 0t28 0`, light, 4, {
			opacity: 0.7,
			round: true
		})
	);
	return (
		waves +
		each(cells, ([x, y]) => hexagon(x, y + 10, 58, dark)) +
		each(cells, ([x, y]) => hexagon(x, y, 50, light)) +
		each(cells, ([x, y], index) => {
			const fill = fields[(first + index) % fields.length];
			const kind = (first + index + 1) % 3;
			const piece =
				kind === 0
					? placed(x, y + 16, forest(fill))
					: kind === 1
						? placed(x, y + 12, house(fill))
						: circle(x, y, 12, fill === light ? accent : light);
			return hexagon(x, y, 43, fill) + piece;
		})
	);
};

const agents: Scene = (_random, { accent, middle, dark, light }) => {
	const agent = (coat: string) =>
		shape('M-70 190Q-66 96 0 88Q66 96 70 190z', coat) +
		shape('M-24 92L0 130L24 92z', light) +
		// Tie, face, glasses
		shape('M-5 108h10l6 50l-11 14l-11-14z', accent) +
		shape('M-30 20h60v36a30 34 0 0 1-60 0z', light) +
		rect(-28, 30, 25, 15, dark, 6) +
		rect(3, 30, 25, 15, dark, 6) +
		rect(-6, 34, 12, 4, dark) +
		// Hat
		shape('M-58 20Q0 2 58 20Q50 30 0 28Q-50 30-58 20z', coat) +
		shape('M-36 16Q-32-26-10-20Q0-12 10-20Q32-26 36 16Q0 8-36 16z', coat) +
		shape('M-36 12Q0 4 36 12V2Q0-6-35 2z', accent);
	return (
		shape('M150 400L-60-20H360z', light, { opacity: 0.55 }) +
		placed(196, 170, agent(middle), 1.12) +
		placed(98, 214, agent(dark), 1.2)
	);
};

const pyramid: Scene = (_random, { accent, middle, dark, light }) => {
	const palm =
		line('M0 30Q6-10-2-44', dark, 8) +
		times(5, (i) => rotated(-100 + i * 50, -2, -44, shape('M-2-44q16-24 0-46q-16 22 0 46z', dark)));
	return (
		circle(214, 112, 44, light) +
		circle(214, 112, 62, light, { opacity: 0.25 }) +
		shape('M30 310L160 130L290 310z', accent) +
		shape('M160 130L290 310H196z', dark) +
		times(4, (i) => line(`M${126 - i * 27} ${178 + i * 36}H${170 + i * 7}`, dark, 3, { opacity: 0.35 })) +
		shape('M-40 330L46 222L130 330z', middle) +
		shape('M46 222L130 330H70z', dark) +
		hills(322, 20, light, 30) +
		hills(368, 24, middle) +
		placed(244, 330, palm)
	);
};

const crown: Scene = (_random, { accent, middle, dark, light }) => {
	const tips: Point[] = [[40, 124], [150, 84], [260, 124]];
	return (
		times(16, (i) => rotated(i * 22.5, 150, 190, shape('M150 190L126-120H174z', light, { opacity: 0.28 }))) +
		shape('M62 280L40 130L102 184L150 92L198 184L260 130L238 280z', accent) +
		shape('M150 92L198 184L260 130L238 280H150z', dark, { opacity: 0.16 }) +
		rect(56, 272, 188, 36, dark, 6) +
		each(tips, ([x, y]) => circle(x, y, 15, middle)) +
		shape('M150 196l18 24l-18 24l-18-24z', light) +
		circle(96, 230, 9, middle) +
		circle(204, 230, 9, middle) +
		times(5, (i) => circle(82 + i * 34, 290, 7, i % 2 ? accent : light)) +
		shape('M80 400q0-50 70-50t70 50z', middle)
	);
};

const tree: Scene = (random, { accent, middle, dark, light }) => {
	const crowns = [
		{ x: 90, y: 190, radius: 58, fill: accent },
		{ x: 208, y: 182, radius: 62, fill: middle },
		{ x: 150, y: 124, radius: 72, fill: accent },
		{ x: 60, y: 236, radius: 34, fill: middle },
		{ x: 246, y: 232, radius: 38, fill: accent }
	];
	const leaf = () => {
		const angle = random() * 6.28;
		const distance = random() * 96;
		const x = Math.trunc(150 + Math.cos(angle) * distance);
		const y = Math.trunc(168 + Math.sin(angle) * distance * 0.75);
		return shape(`M${x} ${y}q9-9 0-18q-9 9 0 18z`, random() < 0.5 ? light : accent);
	};
	const door = shape('M142 376v-30a15 15 0 0 1 30 0v30z', accent) + circle(166, 352, 2.5, dark);
	const window = circle(156, 292, 11, light) + line('M156 281v22M145 292h22', dark, 3);
	return (
		circle(66, 92, 30, light) +
		hills(350, 30, dark) +
		shape('M124 376Q142 300 120 220L148 250L158 190L172 252L204 214Q170 300 190 376z', dark) +
		each(crowns, ({ x, y, radius, fill }) => circle(x, y, radius, fill)) +
		circle(150, 130, 52, middle) +
		times(22, leaf) +
		door +
		window +
		hills(404, 22, middle)
	);
};

const dice: Scene = (random, { sky, accent, middle, dark, light }) =>
	times(7, (i) => circle(150, 300, 300 - i * 44, i % 2 ? sky : light, { opacity: i % 2 ? 1 : 0.45 })) +
	placed(96, 284, die(5, accent, light), 1.5, -18) +
	placed(210, 304, die(3, dark, light), 1.3, 14) +
	placed(158, 158, die(1 + below(random, 6), light, dark), 1.35, 28) +
	placed(242, 96, die(2, middle, light), 0.8, -12) +
	placed(56, 118, die(4, middle, light), 0.66, 20);

const pencil: Scene = (_random, { accent, middle, dark, light }) => {
	const bubble = shape(
		'M34 60h190a22 22 0 0 1 22 22v112a22 22 0 0 1-22 22H120l-48 46v-46H34a22 22 0 0 1-22-22V82a22 22 0 0 1 22-22z',
		light
	);
	const pen =
		rect(176, 170, 48, 170, accent) +
		rect(176, 170, 16, 170, dark, 0, { opacity: 0.2 }) +
		rect(176, 148, 48, 26, middle, 6) +
		rect(176, 172, 48, 10, dark) +
		shape('M176 340L200 392L224 340z', light) +
		shape('M190 370L200 392L210 370z', dark);
	return (
		bubble +
		line('M44 106q18-26 34 0t34 0t34 0t34 0', middle, 10, { round: true }) +
		line('M44 158q18-26 34 0t34 0t20 0', accent, 10, { round: true }) +
		rotated(40, 200, 290, pen)
	);
};

const pawns: Scene = (_random, { accent, middle, dark, light }) =>
	shape('M0 300L300 240V400H0z', dark) +
	times(5, (i) =>
		shape(`M${-30 + i * 80} 400L${40 + i * 52} ${292 - i * 10}h26L${12 + i * 80} 400z`, light, { opacity: 0.16 })
	) +
	circle(230, 90, 40, light) +
	placed(214, 290, pawn(middle, SHADE), 1.25) +
	placed(78, 312, pawn(light, SOFT_SHADE), 1.35) +
	placed(150, 350, pawn(accent, SOFT_SHADE), 1.8);

const globe: Scene = (random, { accent, middle, dark, light }) => {
	const places: Point[] = [[90, 130], [210, 120], [238, 220], [160, 206], [84, 240], [176, 290]];
	const route = `M${places.map((place) => place.join(' ')).join('L')}M90 130L160 206M210 120L160 206L238 220`;
	const land =
		'M60 130Q100 90 140 110Q150 150 110 160Q100 200 76 190Q44 170 60 130z' +
		'M180 190Q230 170 252 200Q250 260 210 290Q180 270 190 240Q168 220 180 190z';
	return (
		circle(154, 200, 122, middle) +
		shape(land, dark, { opacity: 0.45 }) +
		line(route, light, 4, { dash: '3 9', round: true }) +
		each(places, ([x, y], index) => {
			const radius = Math.trunc(10 + random() * 9);
			const fill = index % 2 ? accent : light;
			return (
				times(8, (n) => rotated(n * 45, x, y, rect(x - 2.5, y - radius - 9, 5, 12, fill, 2))) +
				circle(x, y, radius, fill) +
				circle(x - 3, y - 3, radius / 3, dark, { opacity: 0.4 })
			);
		}) +
		line('M154 322v40M96 366h116', dark, 14, { round: true })
	);
};

const cauldron: Scene = (random, { accent, middle, dark, light }) => {
	const flame =
		shape('M-26 0Q-40-34-12-52Q-14-34 0-30Q-4-60 16-78Q14-50 28-34Q36-14 24 0z', accent) +
		shape('M-10 0q-8-18 8-30q16 12 8 30z', light);
	// `mirrored` flips the flame left and right.
	const flames = [
		{ x: 62, scale: 1, mirrored: false },
		{ x: 238, scale: 1, mirrored: true },
		{ x: 112, scale: 0.8, mirrored: false },
		{ x: 188, scale: 0.8, mirrored: true }
	];
	return (
		each(
			flames,
			({ x, scale, mirrored }) =>
				`<g transform="translate(${x} 404) scale(${mirrored ? -scale : scale} ${scale})">${flame}</g>`
		) +
		times(10, (i) => {
			const x = 70 + random() * 160;
			const y = 30 + random() * 130;
			return circle(x, y, 6 + random() * 17, [light, accent, middle][i % 3]);
		}) +
		shape('M44 196h212q24 130-60 158h-92q-84-28-60-158z', dark) +
		shape('M44 196h212q4 24 0 48q-106 24-212 0q-4-24 0-48z', light, { opacity: 0.1 }) +
		ellipse(150, 194, 118, 27, dark) +
		ellipse(150, 191, 100, 18, middle) +
		circle(118, 184, 19, middle) +
		circle(168, 178, 24, middle) +
		circle(200, 190, 13, light) +
		circle(160, 170, 6, light) +
		rotated(24, 226, 120, rect(218, 50, 14, 146, light, 7)) +
		line('M40 222q-26 24 0 50M260 222q26 24 0 50', dark, 11)
	);
};

const field: Scene = (random, { accent, middle, dark, light }) => {
	const machine =
		rect(-30, -54, 56, 38, dark, 8) +
		rect(-20, -46, 18, 12, light, 2) +
		line('M-18-18l-12 40l8 26M14-18l14 40l-6 26M26-40l34 10v30', dark, 9, { roundJoin: true });
	const grain = (index: number) => {
		const x = index * 19 - 4 + random() * 6;
		const y = 270 + random() * 36;
		return (
			line(`M${x} 400V${y}`, dark, 3) +
			times(4, (n) =>
				shape(
					`M${x} ${y + n * 13}q10-3 10-14q-10 2-10 14q-10-3-10-14q10 2 10 14z`,
					index % 3 ? accent : middle
				)
			)
		);
	};
	return (
		circle(150, 180, 74, accent) +
		hills(250, 26, middle) +
		placed(206, 232, machine) +
		shape('M0 270Q150 240 300 270V400H0z', light) +
		times(17, grain)
	);
};

const moon: Scene = (random, { accent, middle, light }) => {
	const clouds = [
		{ x: 60, y: 360, radius: 40 },
		{ x: 110, y: 374, radius: 48 },
		{ x: 180, y: 372, radius: 52 },
		{ x: 244, y: 362, radius: 42 },
		{ x: 20, y: 384, radius: 36 },
		{ x: 286, y: 386, radius: 40 }
	];
	const house =
		rect(-34, -22, 68, 38, accent, 4) +
		shape('M-44-22L0-58L44-22z', middle) +
		rect(-8, -8, 16, 24, light, 2) +
		rect(14, -12, 12, 12, light, 1);
	return (
		stars(random, light, 30, 300) +
		shape('M196 50a84 84 0 1 0 50 130a68 68 0 1 1-50-130z', light) +
		line('M150 236V300', light, 3) +
		placed(150, 330, house) +
		each(clouds, ({ x, y, radius }) => circle(x, y, radius, light)) +
		rect(0, 374, 300, 40, light)
	);
};

const gems: Scene = (random, { accent, middle, dark, light }) => {
	const gem = (fill: string) =>
		shape('M-50-20L-28-50H28L50-20L0 56z', fill) +
		shape('M-50-20h100L0 56z', dark, { opacity: 0.3 }) +
		shape('M-20-20L0 56L20-20L0-50z', light, { opacity: 0.45 }) +
		shape('M-28-50L-20-20L0-50z', light, { opacity: 0.7 });
	return (
		times(12, (i) => rotated(i * 30, 150, 200, shape('M150 200L140-100h20z', light, { opacity: 0.35 }))) +
		placed(150, 150, gem(accent), 1.55, Math.trunc(random() * 16 - 8)) +
		placed(76, 290, gem(middle), 1, -16) +
		placed(220, 300, gem(dark), 1.15, 14) +
		placed(244, 90, gem(middle), 0.5, 20) +
		placed(48, 100, gem(dark), 0.42, -12)
	);
};

const train: Scene = (_random, { accent, middle, dark, light }) => {
	const engine =
		rect(-54, -120, 108, 118, accent, 20) +
		rect(-38, -106, 76, 40, light, 8) +
		rect(-2, -106, 4, 40, accent) +
		circle(-32, -40, 11, light) +
		circle(32, -40, 11, light) +
		shape('M-60-12h120l-14 28h-92z', dark) +
		rect(-20, -134, 40, 16, dark, 5) +
		line('M-16-50h32', dark, 5);
	const sleeper = (i: number) => {
		const half = 10 + i * 19 + i * i * 3;
		return line(`M${150 - half} ${284 + i * i * 7}H${150 + half}`, light, 5 + i * 2);
	};
	return (
		circle(80, 90, 36, light) +
		shape('M0 250L70 170L130 230L210 140L300 250z', middle) +
		shape('M0 400V286Q150 220 300 286V400z', dark) +
		line('M150 262L40 420M150 262L260 420', light, 9) +
		times(5, sleeper) +
		placed(150, 310, engine) +
		times(3, (i) => circle(176 + i * 30, 160 - i * 28, 14 + i * 8, light, { opacity: 0.9 }))
	);
};

/** For each motif its scene. The background in the sky colour is not part of it. */
export const SCENES: Record<MotifName, Scene> = {
	mountains,
	bird,
	planet,
	mars,
	tiles,
	factory,
	castle,
	island,
	agents,
	pyramid,
	crown,
	tree,
	dice,
	pencil,
	meeples: pawns,
	globe,
	cauldron,
	field,
	moon,
	gem: gems,
	train
};

/** A meeple as the path of a filled drawing on 24 x 24, for messages. */
export const MEEPLE =
	'M12 2a4 4 0 0 1 3.6 5.7C19 9 22 10.6 22 12.5c0 1.6-2.6 1.8-4.4 1.9L20 21.5h-6L12 17l-2 4.5H4l2.4-7.1C4.6 14.3 2 14.1 2 12.5 2 10.6 5 9 8.4 7.7A4 4 0 0 1 12 2z';
