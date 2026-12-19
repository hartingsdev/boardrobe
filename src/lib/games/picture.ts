// Own pictures, as far as browser and server share the knowledge: limits, sizes and the address of a
// picture. Pure logic; converting and storing is in src/lib/server/images.ts.

/** An uploaded picture may be at most this large: 10 MB. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** And have at most this many pixels: 50 megapixels. */
export const MAX_IMAGE_PIXELS = 50_000_000;

/**
 * Interlaced pictures (PNG), progressive JPEGs and anything with more than 8 bits per colour have to be
 * held in memory completely by the library while resizing; at 50 megapixels that was measured at up to
 * 465 MB. Above 25 megapixels they are therefore rejected.
 */
export const MAX_HEAVY_IMAGE_PIXELS = 25_000_000;

/** The two stored sizes: wide for the details, narrow for the collection. */
export type ImageSize = 'large' | 'small';
export const IMAGE_SIZES: readonly ImageSize[] = ['large', 'small'];

/** Formats the file picker offers; the format is later recognised by the content. */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

/** Messages that server and browser word the same way. */
export const IMAGE_MESSAGES = {
	empty: 'Choose a picture.',
	format: 'This format doesn’t work. Use a JPEG, PNG or WebP.',
	tooBig: 'The picture is too large. The limit is 10 MB.',
	tooManyPixels: 'The picture has too many pixels. The limit is 50 megapixels.',
	heavy:
		'This picture needs too much memory to process. Save it smaller (25 megapixels at most) and choose it again.',
	busy: 'A lot of pictures are being processed right now. Try again in a minute.',
	unreadable: 'This picture can’t be read. Use a different one.',
	missing: 'This picture doesn’t exist.'
} as const;

/**
 * The form first sends the details and then the picture. If the picture fails, the person should know what
 * has already been saved and what has not.
 */
export const savedWithoutPicture = (reason: string): string => `The details are saved, the picture isn’t: ${reason}`;

/** After an expired sign-in the inputs come back from the draft, a picture does not. */
export const PICTURE_NOT_KEPT = 'The picture isn’t kept: choose it again.';

/**
 * The address of a game's picture, or `null` without one. It contains the id of the picture: if the
 * picture is replaced, the address changes, and the browser may keep the old one for as long as it likes.
 */
export function imageUrl(game: { id: number; imageId: string | null }, size: ImageSize): string | null {
	if (game.imageId === null) return null;
	return `/games/${game.id}/image?v=${encodeURIComponent(game.imageId)}&size=${size}`;
}
