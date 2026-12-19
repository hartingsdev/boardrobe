// Eigene Bilder, soweit Browser und Server dasselbe wissen: Grenzen, Größen und die Adresse eines
// Bildes. Reine Logik; Umwandeln und Speichern steht in src/lib/server/images.ts.

/** Ein hochgeladenes Bild darf höchstens so groß sein: 10 MB. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Und höchstens so viele Pixel haben: 50 Megapixel. */
export const MAX_IMAGE_PIXELS = 50_000_000;

/** Die zwei gespeicherten Größen: breit für die Details, schmal für die Schachtel. */
export type ImageSize = 'gross' | 'klein';
export const IMAGE_SIZES: readonly ImageSize[] = ['gross', 'klein'];

/** Formate, die der Dateiwähler anbietet; erkannt wird das Format später am Inhalt. */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

/** Meldungen, die Server und Browser gleich nennen. */
export const IMAGE_MESSAGES = {
	empty: 'Wähle ein Bild.',
	format: 'Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.',
	tooBig: 'Das Bild ist zu groß. Es darf höchstens 10 MB haben.',
	tooManyPixels: 'Das Bild hat zu viele Pixel. Es darf höchstens 50 Megapixel haben.',
	unreadable: 'Dieses Bild lässt sich nicht lesen. Nimm ein anderes.',
	missing: 'Dieses Bild gibt es nicht.'
} as const;

/** Nach einer abgelaufenen Anmeldung kommen die Eingaben aus dem Entwurf zurück, ein Bild nicht. */
export const PICTURE_NOT_KEPT = 'Das Bild bleibt nicht erhalten: Wähle es noch einmal.';

/**
 * Die Adresse des Bildes eines Spiels, oder `null` ohne Bild. Sie enthält die Kennung des Bildes: Wird
 * das Bild ersetzt, ändert sich die Adresse, und der Browser darf das alte beliebig lange behalten.
 */
export function imageUrl(game: { id: number; imageId: string | null }, size: ImageSize): string | null {
	if (game.imageId === null) return null;
	return `/spiele/${game.id}/bild?v=${encodeURIComponent(game.imageId)}&groesse=${size}`;
}
