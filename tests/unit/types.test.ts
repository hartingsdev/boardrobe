import { describe, expect, it } from 'vitest';
import { textKey } from '#lib/games/types.js';

describe('textKey', () => {
	it('fasst Leerraum zusammen, kürzt und schreibt klein', () => {
		expect(textKey('  FLÜGEL  schlag ')).toBe('flügel schlag');
	});

	it('normalisiert Unicode (NFKC), sodass gleich aussehende Namen gleich werden', () => {
		expect(textKey('U\u0308bung')).toBe(textKey('\u00dcbung'));
		expect(textKey('ﬁsch')).toBe('fisch');
		expect(textKey('Haus\u00a0\u00a0Garten')).toBe('haus garten');
	});

	it('behandelt Tabulatoren und Zeilenumbrüche wie Leerzeichen', () => {
		expect(textKey('Siedler\tvon\nCatan')).toBe('siedler von catan');
	});
});
