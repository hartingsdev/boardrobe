// Testbilder, im Test erzeugt (nichts wird geladen): Fotos mit Metadaten, Bilder in anderen Formaten
// und Dateien, die nur so tun, als wären sie welche.
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';

export const RED = [221, 21, 20];
export const BLUE = [21, 20, 221];

/** Links rot, rechts blau; so erkennt man, ob und wie ein Bild gedreht wurde. */
function halves(width: number, height: number): { data: Buffer; raw: { width: number; height: number; channels: 3 } } {
	const data = Buffer.alloc(width * height * 3);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			data.set(x < width / 2 ? [220, 20, 20] : [20, 20, 220], (y * width + x) * 3);
		}
	}
	return { data, raw: { width, height, channels: 3 } };
}

/** Marke und Ort, die nach der Verarbeitung nirgends mehr stehen dürfen. */
export const CAMERA = 'GeheimKamera-4711';

/**
 * Ein JPEG mit EXIF: Kamera, Aufnahmeort (GPS) und Drehung (`orientation`). Gespeichert ist es
 * `width` × `height`; angezeigt wird es je nach Drehung gedreht. Links rot, rechts blau.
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

/** Ein Bild in diesem Format, links rot, rechts blau. */
export async function picture(format: 'jpeg' | 'png' | 'webp' | 'gif' | 'tiff' | 'avif', width = 300, height = 200): Promise<Buffer> {
	const { data, raw } = halves(width, height);
	return sharp(data, { raw })[format]().toBuffer();
}

/** Ein PNG mit durchscheinenden Bereichen. */
export async function transparent(width = 300, height = 200): Promise<Buffer> {
	return sharp({ create: { width, height, channels: 4, background: { r: 20, g: 120, b: 20, alpha: 0.5 } } })
		.png()
		.toBuffer();
}

/** Ein animiertes WebP: erst rot, dann blau, dann grün. */
export async function animated(): Promise<Buffer> {
	const frame = (background: string) =>
		sharp({ create: { width: 60, height: 40, channels: 3, background } }).png().toBuffer();
	const frames = await Promise.all(['#dd1514', '#1514dd', '#10e010'].map(frame));
	return sharp(frames, { join: { animated: true } }).webp({ loop: 0, delay: [100, 100, 100] }).toBuffer();
}

/**
 * Ein PNG mit diesen Maßen, aber fast ohne Bilddaten: genug zum Lesen der Größe, aber kein Bild.
 * Optional mit Interlace (Adam7) und mit 16 Bit je Farbe.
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
		// Ein einziges Byte Bilddaten: Das Lesen des Kopfes gelingt, das Dekodieren nicht.
		chunk('IDAT', deflateSync(Buffer.from([0]))),
		chunk('IEND', Buffer.alloc(0))
	]);
}

/** Ein einfarbiges JPEG, das schrittweise aufgebaut wird (progressiv); beim Dekodieren braucht es das ganze Bild im Speicher. */
export async function progressiveJpeg(width: number, height: number): Promise<Buffer> {
	return sharp({ create: { width, height, channels: 3, background: '#3a7' } })
		.jpeg({ progressive: true })
		.toBuffer();
}

/** Der Anfang einer HEIC-Datei (iPhone-Foto); mehr braucht die Erkennung nicht. */
export const heic = Buffer.concat([
	Buffer.from([0, 0, 0, 24]),
	Buffer.from('ftypheic', 'latin1'),
	Buffer.alloc(12)
]);

export const svg = Buffer.from(
	'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"/></svg>'
);

/** Eine Textdatei, die auf .jpg endet; die Endung zählt nicht, der Inhalt schon. */
export const renamedText = Buffer.from('Das ist kein Bild, nur eine umbenannte Textdatei.\n');

/** Ein JPEG, das nach dem Anfang nur noch Rauschen enthält. */
export const brokenJpeg = Buffer.concat([
	Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
	Buffer.from('das ist kein JPEG, nur sein Anfang', 'latin1')
]);

/** Liest Format, Maße und Metadaten eines Bildes. */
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

/** Farbe (R, G, B) des Pixels bei x, y. */
export async function pixel(bytes: Uint8Array, x: number, y: number): Promise<number[]> {
	const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const at = (y * info.width + x) * info.channels;
	return [...data.subarray(at, at + 3)];
}

/** Ist die Farbe nahe an der erwarteten (verlustbehaftete Kodierung ändert Werte etwas)? */
export const near = (actual: number[], expected: number[], tolerance = 25): boolean =>
	actual.every((value, index) => Math.abs(value - expected[index]) <= tolerance);
