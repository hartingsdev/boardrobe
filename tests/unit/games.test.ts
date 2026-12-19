import { beforeEach, describe, expect, it } from 'vitest';
import { MOTIFS, type Game, type GameInput } from '#lib/games/types.js';
import { createLocation, deleteLocation, listLocations } from '#lib/server/domain/locations.js';
import {
	archiveGame,
	createGame,
	deleteGame,
	getGame,
	restoreGame,
	searchGames,
	setPlayedBefore,
	updateGame
} from '#lib/server/domain/games.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
let homeA: number;
let cellarA: number;
let homeB: number;
beforeEach(() => {
	fx = testDb();
	homeA = createLocation(fx.db, fx.a, 'Zuhause');
	cellarA = createLocation(fx.db, fx.a, 'Keller');
	homeB = createLocation(fx.db, fx.b, 'Zuhause');
});

const make = (title: string, extra: Partial<GameInput> = {}, account = fx.a, locationId = homeA) =>
	createGame(fx.db, account, { title, locationId, ...extra });
const titles = (games: Game[]) => games.map((game) => game.title);
const addPlay = (gameId: number, account = fx.a) =>
	fx.db
		.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')")
		.run(account, gameId);

describe('Motiv', () => {
	it('kommt aus Suche und Detail, auch im Archiv, und lässt sich ändern und leeren', () => {
		const game = make('Quacksalber', { motif: 'kessel' });
		expect(searchGames(fx.db, fx.a, {})[0].motif).toBe('kessel');
		expect(updateGame(fx.db, fx.a, game.id, { title: 'Neu' }).motif).toBe('kessel');
		expect(updateGame(fx.db, fx.a, game.id, { motif: 'mond' }).motif).toBe('mond');
		archiveGame(fx.db, fx.a, game.id);
		expect(searchGames(fx.db, fx.a, { archived: true })[0].motif).toBe('mond');
		expect(updateGame(fx.db, fx.a, game.id, { motif: null }).motif).toBeNull();
		expect(getGame(fx.db, fx.a, game.id).motif).toBeNull();
	});

	it('nennt bei einem unbekannten Wert alle 21 erlaubten', () => {
		const game = make('Azul');
		for (const run of [
			() => make('X', { motif: 'drache' as never }),
			() => updateGame(fx.db, fx.a, game.id, { motif: 'drache' as never })
		]) {
			const error = expectDomainError(run, 'invalid', 'motif');
			for (const name of MOTIFS) expect(error.message).toContain(name);
		}
		expect(MOTIFS).toHaveLength(21);
	});

	it('nimmt die Datenbank genau die Motive an, die das Schema kennt', () => {
		for (const motif of MOTIFS) expect(make(motif, { motif }).motif).toBe(motif);
	});
});

describe('createGame', () => {
	it('legt ein Spiel mit nur Titel und Standort an; alles andere ist unbekannt oder leer', () => {
		const game = make('Azul');
		expect(game).toEqual({
			id: expect.any(Number),
			title: 'Azul',
			locationId: homeA,
			minPlayers: null,
			maxPlayers: null,
			minMinutes: null,
			maxMinutes: null,
			complexity: null,
			tags: [],
			estimated: [],
			note: null,
			color: null,
			motif: null,
			playedBefore: null,
			bestPlayers: [],
			poorPlayers: [],
			imageId: null,
			archivedAt: null
		});
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('speichert alle Angaben', () => {
		const input: GameInput = {
			title: 'Azul',
			locationId: cellarA,
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'mittel',
			tags: ['Legespiel', 'Familie'],
			note: 'Mit Erweiterung',
			color: 8,
			motif: 'kessel',
			playedBefore: true,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers', 'bestPlayers', 'complexity']
		};
		const { id, imageId, archivedAt, ...stored } = createGame(fx.db, fx.a, input) as Game;
		expect(stored).toEqual(input);
		expect(imageId).toBeNull();
		expect(archivedAt).toBeNull();
		expect(id).toBeGreaterThan(0);
	});

	it('speichert playedBefore false und null unterscheidbar', () => {
		expect(make('A', { playedBefore: false }).playedBefore).toBe(false);
		expect(make('B', { playedBefore: null }).playedBefore).toBeNull();
	});

	it('kürzt den Titel und die Schlagwörter und lässt doppelte Schlagwörter weg', () => {
		const game = make('  Azul  ', { tags: [' Legespiel ', 'legespiel', 'Familie'] });
		expect(game.title).toBe('Azul');
		expect(game.tags).toEqual(['Legespiel', 'Familie']);
	});

	it('lässt zwei Spiele mit gleichem Titel zu; Dubletten prüft der Import', () => {
		make('Azul');
		expect(make('azul').id).not.toBe(make('Azul').id);
	});

	it.each([
		['title', '', 'title'],
		['title', 'x'.repeat(201), 'title'],
		['minPlayers', 0, 'minPlayers'],
		['maxPlayers', 100, 'maxPlayers'],
		['minMinutes', 0, 'minMinutes'],
		['maxMinutes', 6001, 'maxMinutes'],
		['complexity', 'extrem', 'complexity'],
		['tags', ['x'.repeat(41)], 'tags'],
		['note', 'x'.repeat(2001), 'note'],
		['color', 9, 'color'],
		['motif', 'drache', 'motif'],
		['estimated', ['motif'], 'estimated'],
		['bestPlayers', [0], 'bestPlayers'],
		['bestPlayers', 3, 'bestPlayers'],
		['poorPlayers', [100], 'poorPlayers'],
		['poorPlayers', null, 'poorPlayers'],
		['estimated', ['title'], 'estimated'],
		['id', 5, 'id'],
		['archivedAt', 'x', 'archivedAt']
	])('weist %s = %j mit Feld %s ab', (key, value, field) => {
		expectDomainError(() => make('Azul', { [key]: value }), 'invalid', field);
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('weist einen fehlenden oder falschen Titel ab', () => {
		expectDomainError(
			() => createGame(fx.db, fx.a, { locationId: homeA } as GameInput),
			'invalid',
			'title'
		);
		expectDomainError(() => createGame(fx.db, fx.a, null as unknown as GameInput), 'invalid');
	});

	it('weist umgekehrte Bereiche ab: Spieler mit Feld maxPlayers, Minuten mit Feld maxMinutes', () => {
		const players = expectDomainError(
			() => make('Azul', { minPlayers: 5, maxPlayers: 2 }),
			'invalid',
			'maxPlayers'
		);
		expect(players.message).toBe('Die höchste Spielerzahl (2) darf nicht unter der niedrigsten (5) liegen.');
		const minutes = expectDomainError(
			() => make('Azul', { minMinutes: 90, maxMinutes: 30 }),
			'invalid',
			'maxMinutes'
		);
		expect(minutes.message).toBe('Die längste Dauer (30 min) darf nicht unter der kürzesten (90 min) liegen.');
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('nimmt gleiche Grenzen und Bereiche mit nur einer Seite an', () => {
		expect(make('A', { minPlayers: 3, maxPlayers: 3, minMinutes: 20, maxMinutes: 20 }).id).toBeGreaterThan(0);
		expect(make('B', { minPlayers: 5 }).maxPlayers).toBeNull();
		expect(make('C', { maxMinutes: 5 }).minMinutes).toBeNull();
	});

	it('ergibt not_found bei einem Standort eines anderen Kontos und legt nichts an', () => {
		const error = expectDomainError(() => make('Azul', {}, fx.b, homeA), 'not_found', 'locationId');
		expect(error.message).toBe('Diesen Standort gibt es nicht.');
		expect(searchGames(fx.db, fx.b, {})).toEqual([]);
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('ergibt not_found bei einem unbekannten Standort', () => {
		expectDomainError(() => make('Azul', {}, fx.a, 9999), 'not_found', 'locationId');
	});

	it('nimmt Markierungen nur für Felder mit Wert und ohne Dopplung', () => {
		const game = make('Azul', {
			minPlayers: 2,
			tags: ['Familie'],
			estimated: ['tags', 'minPlayers', 'maxPlayers', 'complexity', 'minPlayers']
		});
		expect(game.estimated).toEqual(['minPlayers', 'tags']);
		expect(make('Leer', { tags: [], estimated: ['tags'] }).estimated).toEqual([]);
	});

	describe('empfohlene Spielerzahl', () => {
		it('ordnet die Listen aufsteigend und lässt Doppelte weg', () => {
			const game = make('Azul', { bestPlayers: [4, 3, 4], poorPlayers: [10, 2, 10] });
			expect(game).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2, 10] });
			expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2, 10] });
		});

		it('lässt die Listen ohne Angabe leer und nimmt sie auch ohne bekannte Grenzen an', () => {
			expect(make('A')).toMatchObject({ bestPlayers: [], poorPlayers: [] });
			expect(make('B', { bestPlayers: [7], poorPlayers: [1] })).toMatchObject({ bestPlayers: [7], poorPlayers: [1] });
		});

		it('markiert beide Listen als geschätzt, aber nur mit Zahlen darin', () => {
			const game = make('Azul', {
				bestPlayers: [3],
				estimated: ['poorPlayers', 'bestPlayers', 'tags']
			});
			expect(game.estimated).toEqual(['bestPlayers']);
			expect(make('Beide', { bestPlayers: [3], poorPlayers: [2], estimated: ['poorPlayers', 'bestPlayers'] }).estimated).toEqual([
				'bestPlayers',
				'poorPlayers'
			]);
			expect(make('Leer', { bestPlayers: [], estimated: ['bestPlayers'] }).estimated).toEqual([]);
		});

		it('weist eine Zahl in beiden Listen ab, mit Feld poorPlayers, und nennt die Zahl', () => {
			const error = expectDomainError(
				() => make('Azul', { bestPlayers: [3, 4], poorPlayers: [4, 5] }),
				'invalid',
				'poorPlayers'
			);
			expect(error.message).toContain('4');
			expect(error.message).not.toContain('5');
			const several = expectDomainError(
				() => make('Azul', { bestPlayers: [3, 4, 5], poorPlayers: [5, 3] }),
				'invalid',
				'poorPlayers'
			);
			expect(several.message).toContain('Die 3 und die 5 stehen');
			expect(error.message).toContain('Die 4 steht');
			expect(searchGames(fx.db, fx.a, {})).toEqual([]);
		});

		it('weist Zahlen außerhalb bekannter Grenzen ab, je Liste mit deren Feld', () => {
			const high = expectDomainError(
				() => make('Azul', { minPlayers: 2, maxPlayers: 4, bestPlayers: [3, 5] }),
				'invalid',
				'bestPlayers'
			);
			expect(high.message).toContain('5');
			expect(high.message).toContain('höchstens 4');
			const low = expectDomainError(
				() => make('Azul', { minPlayers: 2, maxPlayers: 4, poorPlayers: [1] }),
				'invalid',
				'poorPlayers'
			);
			expect(low.message).toContain('1');
			expect(low.message).toContain('mindestens 2');
			expect(searchGames(fx.db, fx.a, {})).toEqual([]);
		});

		it('prüft auch eine einzelne bekannte Grenze', () => {
			expectDomainError(() => make('A', { maxPlayers: 4, bestPlayers: [5] }), 'invalid', 'bestPlayers');
			expectDomainError(() => make('B', { minPlayers: 3, poorPlayers: [2] }), 'invalid', 'poorPlayers');
			expect(make('C', { maxPlayers: 4, bestPlayers: [4] }).bestPlayers).toEqual([4]);
			expect(make('D', { minPlayers: 3, poorPlayers: [3, 9] }).poorPlayers).toEqual([3, 9]);
		});

		it('nimmt die Grenzen selbst an', () => {
			expect(make('Azul', { minPlayers: 2, maxPlayers: 4, bestPlayers: [2, 4], poorPlayers: [3] })).toMatchObject({
				bestPlayers: [2, 4],
				poorPlayers: [3]
			});
		});

		it('meldet zuerst einen umgekehrten Bereich, dann die Listen', () => {
			expectDomainError(
				() => make('Azul', { minPlayers: 5, maxPlayers: 2, bestPlayers: [9] }),
				'invalid',
				'maxPlayers'
			);
		});

		it('kennt die Listen auch im Import-Weg über createGame, ohne Filter in der Suche', () => {
			const game = make('Azul', { minPlayers: 2, maxPlayers: 5, bestPlayers: [4], poorPlayers: [2] });
			expect(searchGames(fx.db, fx.a, {})).toEqual([game]);
			expect(searchGames(fx.db, fx.a, { players: 3 })).toEqual([game]);
			expect(() => searchGames(fx.db, fx.a, { bestPlayers: 4 } as never)).toThrow();
		});
	});
});

describe('in einer äußeren Transaktion', () => {
	it('läuft mit und wird mit ihr zurückgerollt', () => {
		const outer = fx.db.transaction(() => {
			make('Azul');
			make('Wingspan');
			throw new Error('Abbruch');
		});
		expect(() => outer()).toThrow('Abbruch');
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('lässt die äußere Transaktion weiterlaufen, wenn ein Aufruf einen Fehler wirft und er abgefangen wird', () => {
		fx.db.transaction(() => {
			make('Azul');
			expectDomainError(() => make('Fremd', {}, fx.a, homeB), 'not_found', 'locationId');
			make('Wingspan');
		})();
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Azul', 'Wingspan']);
	});
});

describe('getGame', () => {
	it('liest auch archivierte Spiele', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(getGame(fx.db, fx.a, game.id).archivedAt).toEqual(expect.any(String));
	});

	it('ergibt not_found für Unbekanntes und Fremdes', () => {
		const game = make('Azul');
		const error = expectDomainError(() => getGame(fx.db, fx.b, game.id), 'not_found');
		expect(error.message).toBe('Dieses Spiel gibt es nicht.');
		expectDomainError(() => getGame(fx.db, fx.a, 9999), 'not_found');
		expectDomainError(() => getGame(fx.db, fx.a, 1.5), 'not_found');
	});
});

describe('searchGames', () => {
	it('liefert ohne Filter alle nicht archivierten Spiele des Kontos, deutsch sortiert', () => {
		make('Zug um Zug');
		make('Azul');
		make('Ärgere dich nicht');
		make('apfel', {}, fx.a, cellarA);
		make('Fremd', {}, fx.b, homeB);
		const old = make('Archiv');
		archiveGame(fx.db, fx.a, old.id);
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual([
			'apfel',
			'Ärgere dich nicht',
			'Azul',
			'Zug um Zug'
		]);
	});

	it('zeigt archivierte Spiele nur mit archived: true', () => {
		make('Azul');
		const old = make('Archiv');
		archiveGame(fx.db, fx.a, old.id);
		expect(titles(searchGames(fx.db, fx.a, { archived: true }))).toEqual(['Archiv']);
		expect(titles(searchGames(fx.db, fx.a, { archived: false }))).toEqual(['Azul']);
	});

	it('findet Text überall im Titel, ohne Beachtung von Groß- und Kleinschreibung', () => {
		make('Flügelschlag');
		make('Azul');
		expect(titles(searchGames(fx.db, fx.a, { text: 'GEL' }))).toEqual(['Flügelschlag']);
		expect(titles(searchGames(fx.db, fx.a, { text: ' flügel ' }))).toEqual(['Flügelschlag']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'FLU\u0308GEL' }))).toEqual(['Flügelschlag']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'zul' }))).toEqual(['Azul']);
		expect(searchGames(fx.db, fx.a, { text: 'nichts' })).toEqual([]);
	});

	it('fasst Leerraum im Suchtext zusammen und ignoriert einen leeren Text', () => {
		make('Zug um Zug');
		make('Azul');
		expect(titles(searchGames(fx.db, fx.a, { text: 'zug   um' }))).toEqual(['Zug um Zug']);
		expect(searchGames(fx.db, fx.a, { text: '   ' })).toHaveLength(2);
		expect(searchGames(fx.db, fx.a, { text: '' })).toHaveLength(2);
	});

	it('nimmt % und _ im Suchtext wörtlich', () => {
		make('100% Wissen');
		make('a_c');
		make('abc');
		make('Azul');
		expect(titles(searchGames(fx.db, fx.a, { text: '%' }))).toEqual(['100% Wissen']);
		expect(titles(searchGames(fx.db, fx.a, { text: '_' }))).toEqual(['a_c']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'a_c' }))).toEqual(['a_c']);
		expect(titles(searchGames(fx.db, fx.a, { text: '\\' }))).toEqual([]);
	});

	it('filtert nach Standort', () => {
		make('Azul');
		make('Keller-Spiel', {}, fx.a, cellarA);
		expect(titles(searchGames(fx.db, fx.a, { locationId: cellarA }))).toEqual(['Keller-Spiel']);
		expect(titles(searchGames(fx.db, fx.a, { locationId: homeA }))).toEqual(['Azul']);
	});

	it('ergibt not_found für einen unbekannten oder fremden Standort im Filter', () => {
		make('Azul');
		expectDomainError(() => searchGames(fx.db, fx.b, { locationId: homeA }), 'not_found', 'locationId');
		expectDomainError(() => searchGames(fx.db, fx.a, { locationId: 9999 }), 'not_found', 'locationId');
	});

	it('behält bei players nur Spiele, deren bekannter Bereich die Zahl enthält', () => {
		make('2 bis 4', { minPlayers: 2, maxPlayers: 4 });
		make('5 bis 8', { minPlayers: 5, maxPlayers: 8 });
		make('genau 4', { minPlayers: 4, maxPlayers: 4 });
		make('unbekannt');
		make('nur bis 3', { maxPlayers: 3 });
		make('nur ab 2', { minPlayers: 2 });
		make('nur bis 6', { maxPlayers: 6 });
		make('nur ab 5', { minPlayers: 5 });
		expect(titles(searchGames(fx.db, fx.a, { players: 4 }))).toEqual(['2 bis 4', 'genau 4']);
		expect(titles(searchGames(fx.db, fx.a, { players: 2 }))).toEqual(['2 bis 4']);
		expect(titles(searchGames(fx.db, fx.a, { players: 8 }))).toEqual(['5 bis 8']);
		expect(searchGames(fx.db, fx.a, { players: 1 })).toEqual([]);
	});

	it('lässt bei players ein Spiel mit nur einer bekannten Grenze weg, auch wenn sie die Zahl nicht ausschließt', () => {
		make('nur ab 2', { minPlayers: 2 });
		make('nur bis 6', { maxPlayers: 6 });
		expect(searchGames(fx.db, fx.a, { players: 4 })).toEqual([]);
		expect(searchGames(fx.db, fx.a, { players: 1 })).toEqual([]);
		expect(searchGames(fx.db, fx.a, { players: 7 })).toEqual([]);
	});

	it('vergleicht maxMinutes mit der längsten Dauer, sonst der kürzesten, und lässt Unbekanntes weg', () => {
		make('30 bis 60', { minMinutes: 30, maxMinutes: 60 });
		make('nur 20', { minMinutes: 20 });
		make('nur 90', { maxMinutes: 90 });
		make('unbekannt');
		expect(titles(searchGames(fx.db, fx.a, { maxMinutes: 60 }))).toEqual(['30 bis 60', 'nur 20']);
		expect(titles(searchGames(fx.db, fx.a, { maxMinutes: 59 }))).toEqual(['nur 20']);
		expect(titles(searchGames(fx.db, fx.a, { maxMinutes: 90 }))).toEqual([
			'30 bis 60',
			'nur 20',
			'nur 90'
		]);
	});

	it('filtert nach Komplexität und Schlagwort (ganz, ohne Groß- und Kleinschreibung)', () => {
		make('Leicht', { complexity: 'leicht', tags: ['Familie', 'Legespiel'] });
		make('Schwer', { complexity: 'schwer', tags: ['Strategie'] });
		make('Ohne');
		expect(titles(searchGames(fx.db, fx.a, { complexity: 'schwer' }))).toEqual(['Schwer']);
		expect(titles(searchGames(fx.db, fx.a, { tag: 'legespiel' }))).toEqual(['Leicht']);
		expect(titles(searchGames(fx.db, fx.a, { tag: ' STRATEGIE ' }))).toEqual(['Schwer']);
		expect(searchGames(fx.db, fx.a, { tag: 'Lege' })).toEqual([]);
	});

	it('verbindet Filter', () => {
		make('Passt', { minPlayers: 2, maxPlayers: 4, maxMinutes: 30, complexity: 'leicht', tags: ['x'] });
		make('Zu lang', { minPlayers: 2, maxPlayers: 4, maxMinutes: 90, complexity: 'leicht', tags: ['x'] });
		make('Zu schwer', { minPlayers: 2, maxPlayers: 4, maxMinutes: 30, complexity: 'schwer', tags: ['x'] });
		expect(
			titles(
				searchGames(fx.db, fx.a, {
					text: 'pass',
					locationId: homeA,
					players: 3,
					maxMinutes: 45,
					complexity: 'leicht',
					tag: 'x',
					archived: false
				})
			)
		).toEqual(['Passt']);
	});

	it('weist ungültige Filter mit dem Feld ab', () => {
		const call = (q: object) => () => searchGames(fx.db, fx.a, q);
		expectDomainError(call({ players: 0 }), 'invalid', 'players');
		expectDomainError(call({ players: 2.5 }), 'invalid', 'players');
		expectDomainError(call({ maxMinutes: 0 }), 'invalid', 'maxMinutes');
		expectDomainError(call({ complexity: 'extrem' }), 'invalid', 'complexity');
		expectDomainError(call({ archived: 'ja' }), 'invalid', 'archived');
		expectDomainError(call({ text: 5 }), 'invalid', 'text');
		expectDomainError(call({ nope: 1 }), 'invalid');
	});

	it('ordnet gleiche Titel stabil nach Nummer', () => {
		const first = make('Azul');
		const second = make('Azul');
		expect(searchGames(fx.db, fx.a, {}).map((game) => game.id)).toEqual([first.id, second.id]);
	});
});

describe('updateGame', () => {
	it('ändert nur die genannten Felder', () => {
		const game = make('Azul', { minPlayers: 2, maxPlayers: 4, note: 'alt', tags: ['a'] });
		const updated = updateGame(fx.db, fx.a, game.id, { note: 'neu', complexity: 'leicht' });
		expect(updated).toEqual({ ...game, note: 'neu', complexity: 'leicht' });
		expect(getGame(fx.db, fx.a, game.id)).toEqual(updated);
	});

	it('kürzt den Titel und findet das Spiel danach unter dem neuen Titel', () => {
		const game = make('Azul');
		updateGame(fx.db, fx.a, game.id, { title: '  Flügelschlag ' });
		expect(titles(searchGames(fx.db, fx.a, { text: 'FLÜGEL' }))).toEqual(['Flügelschlag']);
		expect(searchGames(fx.db, fx.a, { text: 'azul' })).toEqual([]);
	});

	it('lässt Angaben auf null setzen und mit leerem Patch alles stehen', () => {
		const game = make('Azul', { maxPlayers: 4, note: 'x', color: 2, playedBefore: true });
		const cleared = updateGame(fx.db, fx.a, game.id, {
			maxPlayers: null,
			note: null,
			color: null,
			playedBefore: null
		});
		expect(cleared).toEqual({ ...game, maxPlayers: null, note: null, color: null, playedBefore: null });
		expect(updateGame(fx.db, fx.a, game.id, {})).toEqual(cleared);
	});

	it('zieht um, wenn der neue Standort dem Konto gehört', () => {
		const game = make('Azul');
		expect(updateGame(fx.db, fx.a, game.id, { locationId: cellarA }).locationId).toBe(cellarA);
		expect(listLocations(fx.db, fx.a).map((row) => row.gameCount)).toEqual([0, 1]);
	});

	it('ergibt not_found für fremde Standorte und ändert dann nichts', () => {
		const game = make('Azul');
		expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { locationId: homeB, note: 'x' }),
			'not_found',
			'locationId'
		);
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('ergibt not_found für Unbekanntes und Fremdes, auch bei ungültigem Patch', () => {
		const game = make('Azul');
		expectDomainError(() => updateGame(fx.db, fx.b, game.id, { note: 'x' }), 'not_found');
		expectDomainError(() => updateGame(fx.db, fx.b, game.id, { title: '' }), 'not_found');
		expectDomainError(() => updateGame(fx.db, fx.a, 9999, {}), 'not_found');
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('weist ungültige Patches ab und ändert nichts', () => {
		const game = make('Azul');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { title: ' ' }), 'invalid', 'title');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minPlayers: 0 }), 'invalid', 'minPlayers');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { locationId: null } as never), 'invalid', 'locationId');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { id: 5 } as never), 'invalid', 'id');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { imageId: 'x' } as never), 'invalid', 'imageId');
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('prüft den Bereich gegen gespeicherte Werte, wenn ein Patch nur eine Seite ändert', () => {
		const game = make('Azul', { minPlayers: 2, maxPlayers: 4, minMinutes: 30, maxMinutes: 60 });
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minPlayers: 5 }), 'invalid', 'maxPlayers');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 1 }), 'invalid', 'maxPlayers');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minMinutes: 90 }), 'invalid', 'maxMinutes');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { maxMinutes: 10 }), 'invalid', 'maxMinutes');
		expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { minPlayers: 5, maxPlayers: 2 }),
			'invalid',
			'maxPlayers'
		);
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		expect(updateGame(fx.db, fx.a, game.id, { minPlayers: 4 }).minPlayers).toBe(4);
		expect(updateGame(fx.db, fx.a, game.id, { minPlayers: 1, maxPlayers: 9 })).toMatchObject({
			minPlayers: 1,
			maxPlayers: 9
		});
	});

	it('lässt ein Spiel mit einseitigem Bereich um die andere Seite ergänzen, wenn sie passt', () => {
		const game = make('Azul', { minPlayers: 3 });
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 2 }), 'invalid', 'maxPlayers');
		expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 3 }).maxPlayers).toBe(3);
	});

	describe('empfohlene Spielerzahl', () => {
		const withLists = () =>
			make('Azul', { minPlayers: 2, maxPlayers: 6, bestPlayers: [3, 5], poorPlayers: [2] });

		it('ändert eine Liste, ordnet sie und lässt die andere stehen', () => {
			const game = withLists();
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [4, 3, 4] })).toEqual({
				...game,
				bestPlayers: [3, 4]
			});
			expect(updateGame(fx.db, fx.a, game.id, { poorPlayers: [] }).poorPlayers).toEqual([]);
		});

		it('lässt die Listen vertauschen und leeren', () => {
			const game = make('Azul', { bestPlayers: [3], poorPlayers: [4] });
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [4], poorPlayers: [3] })).toMatchObject({
				bestPlayers: [4],
				poorPlayers: [3]
			});
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [], poorPlayers: [] })).toMatchObject({
				bestPlayers: [],
				poorPlayers: []
			});
		});

		it('weist eine Zahl ab, die schon in der anderen Liste steht, mit dem Feld, das geändert wird', () => {
			const game = withLists();
			const poor = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { poorPlayers: [2, 3] }),
				'invalid',
				'poorPlayers'
			);
			expect(poor.message).toContain('3');
			const best = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [2, 3] }),
				'invalid',
				'bestPlayers'
			);
			expect(best.message).toContain('2');
			expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [4], poorPlayers: [4] }),
				'invalid',
				'poorPlayers'
			);
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});

		it('weist eine Liste ab, die die bekannten Grenzen verletzt, auch wenn nur die Liste geändert wird', () => {
			const game = withLists();
			const high = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [3, 7] }),
				'invalid',
				'bestPlayers'
			);
			expect(high.message).toContain('7');
			expect(high.message).toContain('höchstens 6');
			const low = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { poorPlayers: [1] }),
				'invalid',
				'poorPlayers'
			);
			expect(low.message).toContain('1');
			expect(low.message).toContain('mindestens 2');
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});

		it('weist Grenzen ab, zwischen denen eine gespeicherte Zahl nicht mehr liegt, mit dem Feld der Grenze', () => {
			const game = withLists();
			const max = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 4 }),
				'invalid',
				'maxPlayers'
			);
			expect(max.message).toContain('5');
			expect(max.message).toContain('am besten');
			expect(max.message).not.toContain('3');
			const min = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { minPlayers: 4 }),
				'invalid',
				'minPlayers'
			);
			expect(min.message).toContain('3');
			expect(min.message).toContain('am besten');
			expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minPlayers: 3, maxPlayers: 4 }), 'invalid', 'maxPlayers');
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});

		it('nennt bei Liste und Grenze im selben Patch die Liste', () => {
			const game = withLists();
			expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 4, bestPlayers: [5] }),
				'invalid',
				'bestPlayers'
			);
		});

		it('lässt Grenzen und Listen zusammen ändern, wenn sie danach zusammenpassen', () => {
			const game = withLists();
			expect(
				updateGame(fx.db, fx.a, game.id, { minPlayers: 3, maxPlayers: 4, bestPlayers: [3, 4], poorPlayers: [] })
			).toMatchObject({ minPlayers: 3, maxPlayers: 4, bestPlayers: [3, 4], poorPlayers: [] });
		});

		it('lässt eine Grenze leeren, die eine Zahl ausschließen würde', () => {
			const game = withLists();
			expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: null }).maxPlayers).toBeNull();
			expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 8, minPlayers: null }).bestPlayers).toEqual([3, 5]);
		});

		it('prüft nur, wenn ein Patch Grenzen oder Listen berührt', () => {
			const game = withLists();
			expect(updateGame(fx.db, fx.a, game.id, { title: 'Azul Duell', note: 'x', maxMinutes: 30 })).toMatchObject({
				bestPlayers: [3, 5],
				poorPlayers: [2]
			});
		});

		it('legt beim Patch eines Spiels ohne Grenzen keine Grenze fest', () => {
			const game = make('Azul');
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [12], poorPlayers: [1] })).toMatchObject({
				bestPlayers: [12],
				poorPlayers: [1]
			});
		});

		it('weist ungültige Listen ab', () => {
			const game = withLists();
			expectDomainError(() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [0] }), 'invalid', 'bestPlayers');
			expectDomainError(() => updateGame(fx.db, fx.a, game.id, { poorPlayers: null } as never), 'invalid', 'poorPlayers');
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});
	});

	describe('Markierung „geschätzt“', () => {
		const estimatedGame = () =>
			make('Azul', {
				minPlayers: 2,
				maxPlayers: 3,
				complexity: 'mittel',
				tags: ['Familie'],
				estimated: ['minPlayers', 'maxPlayers', 'complexity', 'tags']
			});

		it('nimmt ein geändertes Feld aus estimated; andere Markierungen bleiben', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, { maxPlayers: 4 });
			expect(updated.maxPlayers).toBe(4);
			expect(updated.estimated).toEqual(['minPlayers', 'complexity', 'tags']);
		});

		it('behält die Markierung, wenn der Patch das Feld in estimated nennt; die übrigen bleiben', () => {
			const game = estimatedGame();
			expect(
				updateGame(fx.db, fx.a, game.id, { maxPlayers: 4, estimated: ['maxPlayers'] }).estimated
			).toEqual(['minPlayers', 'maxPlayers', 'complexity', 'tags']);
		});

		it('nimmt mit estimated nur geänderte Felder in die Hand: ungenannte verlieren, andere Markierungen bleiben', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, {
				maxPlayers: 4,
				complexity: 'schwer',
				estimated: ['complexity']
			});
			expect(updated.estimated).toEqual(['minPlayers', 'complexity', 'tags']);
			const other = estimatedGame();
			expect(updateGame(fx.db, fx.a, other.id, { minPlayers: 1, estimated: [] }).estimated).toEqual([
				'maxPlayers',
				'complexity',
				'tags'
			]);
		});

		it('markiert ein geändertes, bisher unmarkiertes Feld, wenn der Patch es in estimated nennt', () => {
			const game = make('Azul', { minPlayers: 2, maxPlayers: 4, estimated: ['maxPlayers'] });
			const updated = updateGame(fx.db, fx.a, game.id, { minPlayers: 3, estimated: ['minPlayers'] });
			expect(updated.estimated).toEqual(['minPlayers', 'maxPlayers']);
		});

		it('markiert nichts, wenn estimated ein Feld nennt, das der Patch nicht ändert', () => {
			const game = make('Azul', { minPlayers: 2, maxPlayers: 4, complexity: 'leicht', estimated: ['minPlayers'] });
			const updated = updateGame(fx.db, fx.a, game.id, {
				maxPlayers: 5,
				estimated: ['complexity', 'maxPlayers']
			});
			expect(updated.estimated).toEqual(['minPlayers', 'maxPlayers']);
			const other = updateGame(fx.db, fx.a, game.id, { maxPlayers: 6, estimated: ['complexity'] });
			expect(other.estimated).toEqual(['minPlayers']);
		});

		it('ersetzt bei einem Patch ohne markierbares Feld mit estimated die ganze Liste, sodass „Stimmt so“ Markierungen entfernt', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, { estimated: ['minPlayers', 'tags'] });
			expect(updated.estimated).toEqual(['minPlayers', 'tags']);
			expect(updated).toEqual({ ...game, estimated: ['minPlayers', 'tags'] });
			expect(updateGame(fx.db, fx.a, game.id, { estimated: [] }).estimated).toEqual([]);
			expect(updateGame(fx.db, fx.a, game.id, { note: 'x', estimated: ['complexity'] }).estimated).toEqual([
				'complexity'
			]);
		});

		it('lässt Markierungen bei Patches ohne markierbare Felder und ohne estimated stehen', () => {
			const game = estimatedGame();
			expect(updateGame(fx.db, fx.a, game.id, { note: 'x', title: 'Neu', color: 3 }).estimated).toEqual(
				game.estimated
			);
		});

		it('nimmt jedes geänderte markierbare Feld heraus, auch Schlagwörter und Komplexität', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, { complexity: 'schwer', tags: ['Neu'] });
			expect(updated.estimated).toEqual(['minPlayers', 'maxPlayers']);
		});

		it('nimmt ein Feld auch heraus, wenn der Patch denselben Wert schreibt', () => {
			const game = estimatedGame();
			expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 3 }).estimated).not.toContain('maxPlayers');
		});

		it('kann ein Feld mit einem Patch nur aus estimated neu markieren', () => {
			const game = make('Azul', { maxPlayers: 4 });
			expect(updateGame(fx.db, fx.a, game.id, { estimated: ['maxPlayers'] }).estimated).toEqual([
				'maxPlayers'
			]);
		});

		it('wirft Markierungen für Felder ohne Wert weg', () => {
			const game = estimatedGame();
			const cleared = updateGame(fx.db, fx.a, game.id, {
				maxPlayers: null,
				estimated: ['maxPlayers']
			});
			expect(cleared.estimated).toEqual(['minPlayers', 'complexity', 'tags']);
			const tagless = updateGame(fx.db, fx.a, estimatedGame().id, { tags: [], estimated: ['tags'] });
			expect(tagless.estimated).toEqual(['minPlayers', 'maxPlayers', 'complexity']);
			expect(
				updateGame(fx.db, fx.a, estimatedGame().id, { estimated: ['minMinutes', 'complexity'] }).estimated
			).toEqual(['complexity']);
		});

		it('ordnet estimated immer gleich, ohne Dopplung', () => {
			const game = make('Azul', { minPlayers: 2, tags: ['a'], complexity: 'leicht' });
			expect(
				updateGame(fx.db, fx.a, game.id, { estimated: ['tags', 'complexity', 'minPlayers', 'tags'] }).estimated
			).toEqual(['minPlayers', 'complexity', 'tags']);
		});

		it('ordnet estimated immer gleich, auch mit den Listen der empfohlenen Spielerzahl', () => {
			const game = make('Azul', { minPlayers: 2, tags: ['a'], bestPlayers: [3], poorPlayers: [2] });
			expect(
				updateGame(fx.db, fx.a, game.id, {
					estimated: ['tags', 'poorPlayers', 'minPlayers', 'bestPlayers', 'poorPlayers']
				}).estimated
			).toEqual(['minPlayers', 'bestPlayers', 'poorPlayers', 'tags']);
		});

		describe('bei den Listen der empfohlenen Spielerzahl', () => {
			const listed = () =>
				make('Azul', {
					minPlayers: 2,
					maxPlayers: 6,
					bestPlayers: [3, 4],
					poorPlayers: [2],
					estimated: ['minPlayers', 'bestPlayers', 'poorPlayers']
				});

			it('nimmt eine geänderte Liste aus estimated, die andere Markierungen bleiben', () => {
				const game = listed();
				expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [4] }).estimated).toEqual([
					'minPlayers',
					'poorPlayers'
				]);
				expect(updateGame(fx.db, fx.a, listed().id, { poorPlayers: [] }).estimated).toEqual([
					'minPlayers',
					'bestPlayers'
				]);
			});

			it('behält die Markierung, wenn der Patch die Liste in estimated nennt', () => {
				const game = listed();
				expect(
					updateGame(fx.db, fx.a, game.id, { bestPlayers: [4], estimated: ['bestPlayers'] }).estimated
				).toEqual(['minPlayers', 'bestPlayers', 'poorPlayers']);
			});

			it('lässt die Markierungen der Listen stehen, wenn nur eine Grenze geändert wird', () => {
				const game = listed();
				expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 8 }).estimated).toEqual([
					'minPlayers',
					'bestPlayers',
					'poorPlayers'
				]);
			});

			it('nimmt mit „Stimmt so“ (estimated ohne weitere Änderung) beide Listen auf einmal heraus', () => {
				const game = listed();
				expect(updateGame(fx.db, fx.a, game.id, { estimated: ['minPlayers'] }).estimated).toEqual(['minPlayers']);
				expect(updateGame(fx.db, fx.a, game.id, { estimated: [] })).toEqual({ ...game, estimated: [] });
			});

			it('wirft die Markierung einer geleerten Liste weg', () => {
				const game = listed();
				expect(
					updateGame(fx.db, fx.a, game.id, { bestPlayers: [], estimated: ['bestPlayers'] }).estimated
				).toEqual(['minPlayers', 'poorPlayers']);
			});
		});
	});

	it('ändert bei archivierten Spielen Angaben, aber keinen Standort', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(updateGame(fx.db, fx.a, game.id, { note: 'x' }).note).toBe('x');
		const error = expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { locationId: cellarA }),
			'invalid',
			'locationId'
		);
		expect(error.message).toBe('Ein archiviertes Spiel lässt sich nicht umziehen. Stelle es zuerst wieder her.');
		// Der Standort bleibt, wo er beim Archivieren war.
		expect(getGame(fx.db, fx.a, game.id).locationId).toBe(homeA);
	});
});

describe('setPlayedBefore', () => {
	it('setzt den Wert für alle genannten Spiele und liefert die Anzahl', () => {
		const one = make('A');
		const two = make('B');
		const three = make('C');
		expect(setPlayedBefore(fx.db, fx.a, [one.id, two.id], false)).toBe(2);
		expect(getGame(fx.db, fx.a, one.id).playedBefore).toBe(false);
		expect(getGame(fx.db, fx.a, two.id).playedBefore).toBe(false);
		expect(getGame(fx.db, fx.a, three.id).playedBefore).toBeNull();
		expect(setPlayedBefore(fx.db, fx.a, [one.id], true)).toBe(1);
		expect(getGame(fx.db, fx.a, one.id).playedBefore).toBe(true);
		expect(setPlayedBefore(fx.db, fx.a, [one.id, two.id], null)).toBe(2);
		expect(getGame(fx.db, fx.a, two.id).playedBefore).toBeNull();
	});

	it('zählt doppelt genannte Spiele einmal und gibt bei keinem Spiel 0 zurück', () => {
		const one = make('A');
		expect(setPlayedBefore(fx.db, fx.a, [one.id, one.id], true)).toBe(1);
		expect(setPlayedBefore(fx.db, fx.a, [], true)).toBe(0);
	});

	it('ergibt bei einer fremden ID not_found und ändert kein Spiel', () => {
		const mine = make('A');
		const theirs = make('B', { playedBefore: null }, fx.b, homeB);
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [mine.id, theirs.id], true), 'not_found');
		expect(getGame(fx.db, fx.a, mine.id).playedBefore).toBeNull();
		expect(getGame(fx.db, fx.b, theirs.id).playedBefore).toBeNull();
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [mine.id, 9999], true), 'not_found');
		expect(getGame(fx.db, fx.a, mine.id).playedBefore).toBeNull();
	});

	it('nimmt bis zu 200 Spiele und weist mehr ab', () => {
		const ids = Array.from({ length: 201 }, (_, i) => make(`Spiel ${i}`).id);
		expect(setPlayedBefore(fx.db, fx.a, ids.slice(0, 200), true)).toBe(200);
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, ids, false), 'invalid', 'ids');
		expect(getGame(fx.db, fx.a, ids[0]).playedBefore).toBe(true);
	});

	it('weist ungültige Eingaben ab', () => {
		const game = make('A');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [game.id], 'ja' as never), 'invalid', 'value');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [game.id], undefined as never), 'invalid', 'value');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [1.5], true), 'invalid', 'ids');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, 'x' as never, true), 'invalid', 'ids');
		// Auch ein falscher Elementtyp bekommt die deutsche Meldung, nicht die englische von zod.
		for (const ids of [[game.id, 'a'], [null], [{}], [game.id, 1.5], [true]]) {
			const error = expectDomainError(() => setPlayedBefore(fx.db, fx.a, ids as never, true), 'invalid', 'ids');
			expect(error.message).toBe('Die Spiele müssen als Liste von Nummern angegeben werden.');
		}
		expect(getGame(fx.db, fx.a, game.id).playedBefore).toBeNull();
	});
});

describe('archiveGame und restoreGame', () => {
	it('archiviert: Zeitpunkt gesetzt, Standort bleibt, Spiel nicht mehr im Regal', () => {
		const game = make('Azul');
		const archived = archiveGame(fx.db, fx.a, game.id);
		expect(archived).toEqual({ ...game, locationId: homeA, archivedAt: expect.any(String) });
		expect(getGame(fx.db, fx.a, game.id).locationId).toBe(homeA);
		// Im Archiv findet die Suche es weiter an seinem Standort.
		expect(titles(searchGames(fx.db, fx.a, { archived: true, locationId: homeA }))).toEqual(['Azul']);
		expect(archived.archivedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u);
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
		expect(listLocations(fx.db, fx.a)[0].gameCount).toBe(0);
	});

	it('archiviert ein archiviertes Spiel folgenlos noch einmal', () => {
		const game = make('Azul');
		const first = archiveGame(fx.db, fx.a, game.id);
		expect(archiveGame(fx.db, fx.a, game.id)).toEqual(first);
	});

	it('stellt mit Standort wieder her', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id, cellarA)).toEqual({ ...game, locationId: cellarA });
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Azul']);
	});

	it('stellt ohne Angabe am alten Standort wieder her', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id)).toEqual(game);
		expect(titles(searchGames(fx.db, fx.a, { locationId: homeA }))).toEqual(['Azul']);
	});

	it('verlangt beim Wiederherstellen einen Standort, wenn der alte gelöscht wurde', () => {
		const game = make('Azul', {}, fx.a, cellarA);
		archiveGame(fx.db, fx.a, game.id);
		deleteLocation(fx.db, fx.a, cellarA);
		expect(getGame(fx.db, fx.a, game.id).locationId).toBeNull();
		const error = expectDomainError(() => restoreGame(fx.db, fx.a, game.id), 'invalid', 'locationId');
		expect(error.message).toBe('Wähle einen Standort, an dem das Spiel wieder stehen soll.');
		expect(getGame(fx.db, fx.a, game.id).archivedAt).not.toBeNull();
		expect(restoreGame(fx.db, fx.a, game.id, homeA)).toEqual({ ...game, locationId: homeA, archivedAt: null });
	});

	it('ergibt beim Wiederherstellen not_found für fremde oder unbekannte Standorte', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expectDomainError(() => restoreGame(fx.db, fx.a, game.id, homeB), 'not_found', 'locationId');
		expectDomainError(() => restoreGame(fx.db, fx.a, game.id, 9999), 'not_found', 'locationId');
		expect(getGame(fx.db, fx.a, game.id).archivedAt).not.toBeNull();
	});

	it('stellt ein Spiel, das nicht archiviert ist, folgenlos wieder her und zieht es nicht um', () => {
		const game = make('Azul');
		expect(restoreGame(fx.db, fx.a, game.id)).toEqual(game);
		expect(restoreGame(fx.db, fx.a, game.id, cellarA)).toEqual(game);
		expect(getGame(fx.db, fx.a, game.id).locationId).toBe(homeA);
	});

	it('prüft auch bei einem folgenlosen Wiederherstellen den Standort', () => {
		const game = make('Azul');
		expectDomainError(() => restoreGame(fx.db, fx.a, game.id, homeB), 'not_found', 'locationId');
	});

	it('behält Partien und Angaben beim Archivieren und Wiederherstellen', () => {
		const game = make('Azul', { minPlayers: 2, tags: ['x'], estimated: ['minPlayers'] });
		addPlay(game.id);
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id, homeA)).toEqual(game);
		expect(fx.db.prepare('SELECT COUNT(*) AS n FROM plays').get()).toEqual({ n: 1 });
	});
});

// Hier gibt es keine Bilder; deren Dateien prüft images.test.ts.
const noImages = { dataDir: '/nicht/vorhanden' };

describe('deleteGame', () => {
	it('löscht ein Spiel ohne Partie', () => {
		const game = make('Azul');
		make('Anderes');
		deleteGame(fx.db, noImages, fx.a, game.id);
		expectDomainError(() => getGame(fx.db, fx.a, game.id), 'not_found');
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Anderes']);
	});

	it('löscht auch ein archiviertes Spiel ohne Partie', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		deleteGame(fx.db, noImages, fx.a, game.id);
		expectDomainError(() => getGame(fx.db, fx.a, game.id), 'not_found');
	});

	it('ergibt conflict bei einem Spiel mit Partie und lässt es stehen', () => {
		const game = make('Azul');
		addPlay(game.id);
		const error = expectDomainError(() => deleteGame(fx.db, noImages, fx.a, game.id), 'conflict');
		expect(error.message).toBe('Zu diesem Spiel gibt es Partien. Archiviere es stattdessen.');
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});
});

describe('fremde Spiele', () => {
	type Call = (db: typeof fx.db, account: number, game: number) => unknown;
	const calls: [string, Call][] = [
		['getGame', (db, account, id) => getGame(db, account, id)],
		['updateGame', (db, account, id) => updateGame(db, account, id, { note: 'x' })],
		['archiveGame', (db, account, id) => archiveGame(db, account, id)],
		['restoreGame', (db, account, id) => restoreGame(db, account, id, homeB)],
		['deleteGame', (db, account, id) => deleteGame(db, noImages, account, id)],
		['setPlayedBefore', (db, account, id) => setPlayedBefore(db, account, [id], true)]
	];

	it.each(calls)('ergeben bei %s not_found und ändern nichts', (_name, call) => {
		const mine = make('Azul', { playedBefore: null, note: 'a' });
		archiveGame(fx.db, fx.a, make('Alt').id);
		const before = JSON.stringify(searchGames(fx.db, fx.a, { archived: true }).concat(searchGames(fx.db, fx.a, {})));
		expectDomainError(() => call(fx.db, fx.b, mine.id), 'not_found');
		expect(
			JSON.stringify(searchGames(fx.db, fx.a, { archived: true }).concat(searchGames(fx.db, fx.a, {})))
		).toBe(before);
	});

	it('zeigt dem anderen Konto in keiner Suche etwas', () => {
		make('Azul');
		expect(searchGames(fx.db, fx.b, {})).toEqual([]);
		expect(searchGames(fx.db, fx.b, { text: 'azul', archived: true })).toEqual([]);
	});
});
