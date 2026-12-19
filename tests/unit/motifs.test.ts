import { describe, expect, it } from 'vitest';
import { boxColor, motifFor } from '#lib/games/motifs.js';

describe('motifFor', () => {
	const tiles = motifFor([]);

	it('zeigt ohne Schlagwort Plättchen', () => {
		expect(tiles).toContain('<path');
		expect(motifFor(['Erstausgabe'])).toBe(tiles);
		expect(motifFor(['Legespiel'])).toBe(tiles);
	});

	it('zeigt für Stichspiele Karten', () => {
		expect(motifFor(['Stichspiel'])).toContain('<rect');
		expect(motifFor(['Stichspiel'])).toBe(motifFor(['Kartenspiel']));
	});

	it('nimmt das erste Schlagwort mit Motiv, ohne auf Groß- und Kleinschreibung zu achten', () => {
		expect(motifFor(['Neu', ' würfelspiel ', 'Kartenspiel'])).toBe(motifFor(['Würfelspiel']));
		expect(motifFor(['Würfelspiel'])).not.toBe(tiles);
	});

	it('hat für jede Art aus dem Prototyp ein eigenes Motiv', () => {
		const kinds = [
			'Legespiel',
			'Kartenspiel',
			'Kooperativ',
			'Aufbauspiel',
			'Wortspiel',
			'Wirtschaftsspiel',
			'Würfelspiel',
			'Strategiespiel',
			'Glücksspiel'
		];
		expect(new Set(kinds.map((kind) => motifFor([kind]))).size).toBe(kinds.length);
	});

	it('übernimmt nie Text aus den Schlagwörtern', () => {
		expect(motifFor(['<script>alert(1)</script>'])).toBe(tiles);
	});
});

describe('boxColor', () => {
	it('nimmt die gewählte Farbe, sonst eine feste nach der Nummer', () => {
		expect(boxColor({ id: 7, color: 5 })).toBe(3);
		expect(boxColor({ id: 5, color: null })).toBe(6);
		expect(boxColor({ id: 6, color: null })).toBe(1);
	});

	it('findet zu jeder der acht Plakatfarben eine der sechs Schachtelfarben; umgesetzte bleiben, wie sie waren', () => {
		for (let color = 1; color <= 8; color++) expect([1, 2, 3, 4, 5, 6]).toContain(boxColor({ id: 1, color }));
		// Rot, Gelb, Grün, Blau, Violett, Türkis nach Migration 3.
		expect([3, 1, 5, 4, 8, 7].map((color) => boxColor({ id: 1, color }))).toEqual([1, 2, 3, 4, 5, 6]);
	});
});
