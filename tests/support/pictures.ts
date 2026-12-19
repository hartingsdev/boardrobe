// Test pictures, made in the test (nothing is loaded): photos with metadata, pictures in other formats and
// files that only pretend to be pictures.
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';

export const RED = [221, 21, 20];
export const BLUE = [21, 20, 221];

/** Left red, right blue; this shows whether and how a picture was rotated. */
function halves(width: number, height: number): { data: Buffer; raw: { width: number; height: number; channels: 3 } } {
	const data = Buffer.alloc(width * height * 3);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			data.set(x < width / 2 ? [220, 20, 20] : [20, 20, 220], (y * width + x) * 3);
		}
	}
	return { data, raw: { width, height, channels: 3 } };
}

/** Make and place, which must not appear anywhere after processing. */
export const CAMERA = 'SecretCamera-4711';

/**
 * A JPEG with EXIF: camera, place (GPS) and rotation (`orientation`). It is stored as `width` × `height`
 * and shown rotated depending on the orientation. Left red, right blue.
 */
export async function photo(width = 300, height = 200, orientation = 1): Promise<Buffer> {
	const { data, raw } = halves(width, height);
	return sharp(data, { raw })
		.jpeg({ quality: 92 })
		.withExif({
			IFD0: { Make: CAMERA },
			IFD3: {
				GPSLatitudeRef: 'N',
				GPSLatitude: '52/1 31/1 12/1',
				GPSLongitudeRef: 'E',
				GPSLongitude: '13/1 24/1 36/1'
			}
		})
		.withMetadata({ orientation })
		.toBuffer();
}

/** A picture in this format, left red, right blue. */
export async function picture(format: 'jpeg' | 'png' | 'webp' | 'gif' | 'tiff' | 'avif', width = 300, height = 200): Promise<Buffer> {
	const { data, raw } = halves(width, height);
	return sharp(data, { raw })[format]().toBuffer();
}

/** A PNG with translucent areas. */
export async function transparent(width = 300, height = 200): Promise<Buffer> {
	return sharp({ create: { width, height, channels: 4, background: { r: 20, g: 120, b: 20, alpha: 0.5 } } })
		.png()
		.toBuffer();
}

/** An animated WebP: first red, then blue, then green. */
export async function animated(): Promise<Buffer> {
	const frame = (background: string) =>
		sharp({ create: { width: 60, height: 40, channels: 3, background } }).png().toBuffer();
	const frames = await Promise.all(['#dd1514', '#1514dd', '#10e010'].map(frame));
	return sharp(frames, { join: { animated: true } }).webp({ loop: 0, delay: [100, 100, 100] }).toBuffer();
}

/**
 * A PNG with these dimensions but almost without image data: enough to read the size, but not a picture.
 * Optionally interlaced (Adam7) and with 16 bits per colour.
 */
export function pngHeader(
	width: number,
	height: number,
	{ interlaced = false, bitDepth = 8 }: { interlaced?: boolean; bitDepth?: 8 | 16 } = {}
): Buffer {
	const chunk = (type: string, body: Buffer) => {
		const head = Buffer.alloc(8);
		head.writeUInt32BE(body.length, 0);
		head.write(type, 4, 'latin1');
		const tail = Buffer.alloc(4);
		tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
		return Buffer.concat([head, body, tail]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr.set([bitDepth, 2, 0, 0, interlaced ? 1 : 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr),
		// A single byte of image data: reading the header works, decoding does not.
		chunk('IDAT', deflateSync(Buffer.from([0]))),
		chunk('IEND', Buffer.alloc(0))
	]);
}

/** A single-colour JPEG that is built up step by step (progressive); decoding needs the whole picture in memory. */
export async function progressiveJpeg(width: number, height: number): Promise<Buffer> {
	return sharp({ create: { width, height, channels: 3, background: '#3a7' } })
		.jpeg({ progressive: true })
		.toBuffer();
}

/** The beginning of a HEIC file (iPhone photo); recognising it takes no more than that. */
export const heic = Buffer.concat([
	Buffer.from([0, 0, 0, 24]),
	Buffer.from('ftypheic', 'latin1'),
	Buffer.alloc(12)
]);

export const svg = Buffer.from(
	'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"/></svg>'
);

/** A text file ending in .jpg; the extension does not count, the content does. */
export const renamedText = Buffer.from('This is not a picture, just a renamed text file.\n');

/** A JPEG that contains only noise after its beginning. */
export const brokenJpeg = Buffer.concat([
	Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
	Buffer.from('this is not a JPEG, only its beginning', 'latin1')
]);

/** Reads format, dimensions and metadata of a picture. */
export async function inspect(bytes: Uint8Array) {
	const meta = await sharp(bytes).metadata();
	return {
		format: meta.format,
		width: meta.width,
		height: meta.height,
		pages: meta.pages,
		hasExif: meta.exif !== undefined,
		hasXmp: meta.xmp !== undefined,
		hasIcc: meta.icc !== undefined,
		orientation: meta.orientation
	};
}

/** Colour (R, G, B) of the pixel at x, y. */
export async function pixel(bytes: Uint8Array, x: number, y: number): Promise<number[]> {
	const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const at = (y * info.width + x) * info.channels;
	return [...data.subarray(at, at + 3)];
}

/** Is the colour close to the expected one (lossy encoding changes values a little)? */
export const near = (actual: number[], expected: number[], tolerance = 25): boolean =>
	actual.every((value, index) => Math.abs(value - expected[index]) <= tolerance);
