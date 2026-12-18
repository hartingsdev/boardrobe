/** Vergleichsschlüssel für Namen und Titel: NFKC, Leerraum zusammenfassen und kürzen, kleingeschrieben. */
export function textKey(s: string): string {
	return s.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('de');
}
