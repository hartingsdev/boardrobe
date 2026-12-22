import type { Texts } from '../types.js';
import type { pictureProblems as english } from '../en/pictures.js';

export const pictureProblems: Record<keyof typeof english, string> = {
	pictureEmpty: 'Wähle ein Bild.',
	pictureFormat: 'Dieses Format geht nicht. Nimm ein Bild als JPEG, PNG oder WebP.',
	pictureTooBig: 'Das Bild ist zu groß. Mehr als 10 MB gehen nicht.',
	pictureTooManyPixels: 'Das Bild hat zu viele Pixel. Mehr als 50 Megapixel gehen nicht.',
	pictureTooHeavy:
		'Dieses Bild braucht beim Verarbeiten zu viel Speicher. Speichere es kleiner (höchstens 25 Megapixel) und wähle es noch einmal.',
	picturesBusy: 'Gerade werden viele Bilder verarbeitet. Versuch es in einer Minute noch einmal.',
	pictureUnreadable: 'Dieses Bild lässt sich nicht lesen. Nimm ein anderes.',
	pictureMissing: 'Dieses Bild gibt es nicht.'
};

export const pictures: Texts['pictures'] = {
	empty: pictureProblems.pictureEmpty,
	tooBig: pictureProblems.pictureTooBig,
	expired: 'Deine Anmeldung war abgelaufen. Wähle das Bild noch einmal.',
	notSaved: 'Das Bild ließ sich nicht speichern. Versuch es gleich noch einmal.',
	notSent: 'Das Bild ließ sich nicht senden. Prüf deine Verbindung und versuch es noch einmal.',
	notRemoved: 'Das Bild ließ sich nicht entfernen. Versuch es gleich noch einmal.',
	notRemovedOffline: 'Das Bild ließ sich nicht entfernen. Prüf deine Verbindung und versuch es noch einmal.',
	savedWithout: (reason) => `Die Angaben sind gespeichert, das Bild nicht: ${reason}`,
	notKept: 'Deine Eingaben sind noch da. Speichere sie noch einmal. Nur das Bild fehlt: Wähle es neu aus.',
	field: 'Eigenes Bild (optional)',
	fieldHint: 'JPEG, PNG oder WebP bis 10 MB. Am Handy kannst du auch ein Foto machen.',
	noPreview: 'Für dieses Bild gibt es hier keine Vorschau. Die App prüft es beim Speichern.',
	previewAlt: 'Vorschau der gewählten Datei',
	savedUnavailable:
		'Das gespeicherte Bild lässt sich gerade nicht laden. Du kannst ein neues wählen oder es entfernen.',
	savedAlt: 'Das gespeicherte Bild',
	onlyColours: 'Mit eigenem Bild bestimmt das Poster nur die Farben.',
	discard: 'Auswahl verwerfen',
	willBeRemoved: 'Das Bild wird beim Speichern entfernt.',
	keep: 'Bild behalten',
	remove: 'Bild entfernen',
	sending: 'Bild wird gesendet …',
	removing: 'Bild wird entfernt …',
	alt: (title) => `Dein Bild von „${title}“`
};
