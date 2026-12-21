import { beforeEach, describe, expect, it } from 'vitest';
import type { Game, PlayPatch } from '#lib/shared/types.js';
import { archiveGame, createGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation, deleteLocation, renameLocation } from '#lib/server/domain/locations.js';
import {
	countPlays,
	createPlay,
	deletePlay,
	listPlays,
	newestPlays,
	otherPlaces,
	playDays,
	updatePlay,
	type Play,
	type PlayInput
} from '#lib/server/domain/plays.js';
import { createPlayer, deletePlayer, listPlayers, renamePlayer, setRegular } from '#lib/server/domain/players.js';
import { statistics } from '#lib/server/domain/stats.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

const NOW = new Date('2026-12-18T12:00:00Z');

let fx: ReturnType<typeof testDb>;
let home: number;
let cellar: number;
let azul: Game;
let homeB: number;
let gameB: Game;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Home');
	cellar = createLocation(fx.db, fx.a, 'Cellar');
	azul = createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
	homeB = createLocation(fx.db, fx.b, 'Home');
	gameB = createGame(fx.db, fx.b, { title: 'Catan', locationId: homeB });
});

const play = (input: Partial<PlayInput> = {}, account = fx.a, now = NOW) =>
	createPlay(fx.db, account, { gameId: azul.id, ...input }, now);
const names = (p: Play) => p.players.map((player) => player.name);
const playerNames = (account = fx.a) => listPlayers(fx.db, account).map((player) => player.name);
const count = (table: string) =>
	(fx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('guests', () => {
	const guests = (p: Play) => p.guests.map(({ name }) => name);

	it('belong only to their play, each name once', () => {
		const created = play({ newPlayers: ['Anna'], guests: [' Jonas ', 'Eva', 'JONAS'] });
		expect(names(created)).toEqual(['Anna']);
		expect(guests(created)).toEqual(['Jonas', 'Eva']);
		expect(playerNames()).toEqual(['Anna']);
		play({ guests: ['Jonas'] });
		expect(listPlays(fx.db, fx.a, {}).map(guests)).toEqual([['Jonas'], ['Jonas', 'Eva']]);
		deletePlay(fx.db, fx.a, created.id);
		expect(count('play_guests')).toBe(1);
	});

	it('a name that belongs to a player means that player, also one who is off the list, who stays off it', () => {
		const [anna, ben] = ['Anna', 'Ben'].map((name) => createPlayer(fx.db, fx.a, name));
		setRegular(fx.db, fx.a, ben, false);
		const created = play({ playerIds: [anna], guests: ['ANNA', 'ben', 'Jonas'] });
		expect(created.players.map(({ id }) => id)).toEqual([anna, ben]);
		expect(guests(created)).toEqual(['Jonas']);
		expect(playerNames()).toEqual(['Anna']);
	});

	it('stay with a change that does not name them, and are replaced as a whole', () => {
		const created = play({ newPlayers: ['Anna'], guests: ['Jonas', 'Cem'] });
		expect(guests(updatePlay(fx.db, fx.a, created.id, { note: 'x', playerIds: [] }, NOW))).toEqual(['Jonas', 'Cem']);
		const changed = updatePlay(fx.db, fx.a, created.id, { guests: ['Eva', 'anna'] }, NOW);
		expect([names(changed), guests(changed)]).toEqual([['Anna'], ['Eva']]);
		expect(guests(updatePlay(fx.db, fx.a, created.id, { guests: [] }, NOW))).toEqual([]);
	});

	it('a guest becomes a regular player, and the play belongs to that player', () => {
		const created = play({ guests: ['Jonas', 'Eva'] });
		const changed = updatePlay(fx.db, fx.a, created.id, { playerIds: [], newPlayers: ['Jonas'], guests: ['Eva'] }, NOW);
		expect([names(changed), guests(changed)]).toEqual([['Jonas'], ['Eva']]);
		expect(playerNames()).toEqual(['Jonas']);
	});

	describe('who becomes a player is no longer a guest, also if the change does not name the guests', () => {
		const people = (p: Play) => [names(p), guests(p), p.winners];
		const change = (id: number, patch: PlayPatch) => people(updatePlay(fx.db, fx.a, id, patch, NOW));

		it('as a new player, and the win counts once', () => {
			const { id } = play({ guests: ['Jonas', 'Eva'], winners: ['Jonas'] });
			expect(change(id, { newPlayers: ['JONAS'] })).toEqual([['JONAS'], ['Eva'], ['JONAS']]);
			expect(people(listPlays(fx.db, fx.a, {})[0])).toEqual([['JONAS'], ['Eva'], ['JONAS']]);
			expect(count('play_guests')).toBe(1);
			expect(statistics(fx.db, fx.a, '2026-12-18').wins).toMatchObject([{ won: 1, plays: 1 }]);
		});

		it('as an existing player by id, who did not win if the guest did not', () => {
			const { id } = play({ guests: ['Jonas', 'Eva'], winners: ['Eva'] });
			const jonas = createPlayer(fx.db, fx.a, 'jonas');
			expect(change(id, { note: 'x' })).toEqual([[], ['Jonas', 'Eva'], ['Eva']]);
			expect(change(id, { playerIds: [jonas] })).toEqual([['jonas'], ['Eva'], ['Eva']]);
			expect(change(id, { winners: ['Jonas'] })).toEqual([['jonas'], ['Eva'], ['jonas']]);
		});

		it('and takes no second seat at a full table', () => {
			const { id } = play({ guests: ['Jonas', ...Array.from({ length: 998 }, (_, i) => `Guest ${i}`)] });
			const changed = updatePlay(fx.db, fx.a, id, { newPlayers: ['Jonas'] }, NOW);
			expect([changed.players.length, changed.guests.length]).toEqual([1, 998]);
		});

		it('but a player of another account with that name changes nothing', () => {
			const { id } = play({ guests: ['Jonas'] });
			const jonasB = createPlayer(fx.db, fx.b, 'Jonas');
			expectDomainError(() => updatePlay(fx.db, fx.a, id, { playerIds: [jonasB] }, NOW), 'not_found', 'playerIds');
			expect(people(listPlays(fx.db, fx.a, {})[0])).toEqual([[], ['Jonas'], []]);
		});
	});

	describe('a play stored earlier with the same person as player and guest', () => {
		const people = (p: Play) => [names(p), guests(p), p.winners];
		/** As an earlier version could save it. */
		function doubled(playerWon: 0 | 1, guestWon: 0 | 1) {
			const { id, players } = play({ newPlayers: ['Jonas', 'Anna'], guests: ['Eva'] });
			fx.db.prepare("INSERT INTO play_guests (play_id, name, won) VALUES (?, 'jonas', ?)").run(id, guestWon);
			const jonas = players.find(({ name }) => name === 'Jonas')!.id;
			fx.db.prepare('UPDATE play_players SET won = ? WHERE play_id = ? AND player_id = ?').run(playerWon, id, jonas);
			return { id, jonas };
		}

		it('is read with this person once, as a player, together with the win', () => {
			for (const [player, guest] of [[1, 1], [0, 1], [1, 0]] as const) {
				doubled(player, guest);
				expect(people(newestPlays(fx.db, fx.a, 1)[0])).toEqual([['Anna', 'Jonas'], ['Eva'], ['Jonas']]);
			}
			const { wins } = statistics(fx.db, fx.a, '2026-12-18');
			expect(wins.map(({ player, won, plays }) => [player.name, won, plays])).toEqual([['Anna', 0, 3], ['Jonas', 3, 3]]);
		});

		it('is put right by any change', () => {
			const { id } = doubled(0, 1);
			expect(people(updatePlay(fx.db, fx.a, id, { note: 'x' }, NOW))).toEqual([['Anna', 'Jonas'], ['Eva'], ['Jonas']]);
			expect(count('play_guests')).toBe(1);
		});

		it('loses this person completely if the player is taken off it', () => {
			const { id } = doubled(1, 1);
			expect(people(updatePlay(fx.db, fx.a, id, { playerIds: [] }, NOW))).toEqual([[], ['Eva'], []]);
		});

		it('stays as it is stored when somebody else in it gets another name', () => {
			const { id } = doubled(0, 1);
			renamePlayer(fx.db, fx.a, newestPlays(fx.db, fx.a, 1)[0].players.find(({ name }) => name === 'Anna')!.id, 'Ann');
			expect(count('play_guests')).toBe(2);
			expect(newestPlays(fx.db, fx.a, 1)[0].id).toBe(id);
		});

		it('does not bring the guest back when the player gets another name', () => {
			const { id, jonas } = doubled(0, 1);
			renamePlayer(fx.db, fx.a, jonas, 'JONAS');
			renamePlayer(fx.db, fx.a, jonas, 'Jonathan');
			expect(people(newestPlays(fx.db, fx.a, 1)[0])).toEqual([['Anna', 'Jonathan'], ['Eva'], ['Jonathan']]);
			expect(newestPlays(fx.db, fx.a, 1)[0].id).toBe(id);
		});
	});

	it('naming somebody in newPlayers puts them back on the list', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		setRegular(fx.db, fx.a, anna, false);
		expect(play({ newPlayers: ['anna'] }).players).toEqual([{ id: anna, name: 'Anna' }]);
		expect(playerNames()).toEqual(['Anna']);
	});

	it('count towards the limit of a play, together with the players', () => {
		const many = (n: number) => Array.from({ length: n }, (_, i) => `Guest ${i}`);
		expect(play({ newPlayers: ['Anna'], guests: many(998) }).guests).toHaveLength(998);
		expectDomainError(() => play({ newPlayers: ['Ben'], guests: many(999) }), 'invalid', 'guests');
		const created = play({ guests: many(999) });
		expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { newPlayers: ['Cem'] }, NOW), 'invalid', 'guests');
		for (const wrong of [[''], 'Jonas', [5], [null], many(1000)]) {
			expectDomainError(() => play({ guests: wrong as never }), 'invalid', 'guests');
		}
		expect(playerNames()).toEqual(['Anna']);
	});
});

describe('createPlay', () => {
	it('takes today and the location of the game if both are missing', () => {
		const created = play();
		expect(created).toEqual({
			id: expect.any(Number),
			game: { id: azul.id, title: 'Azul' },
			playedOn: '2026-12-18',
			locationId: home,
			locationName: 'Home',
			players: [],
			guests: [],
			expansions: [],
			note: null,
			outcome: null,
			outcomeReasons: [],
			winners: [],
			won: null
		});
		expect(listPlays(fx.db, fx.a, {})).toEqual([created]);
	});

	it('works out “today” by Berlin time', () => {
		expect(play({}, fx.a, new Date('2026-12-18T23:30:00Z')).playedOn).toBe('2026-12-19');
	});

	it('leaves the location empty for locationId null and takes a given location', () => {
		const none = play({ locationId: null });
		expect([none.locationId, none.locationName]).toEqual([null, null]);
		const named = play({ locationId: cellar });
		expect([named.locationId, named.locationName]).toEqual([cellar, 'Cellar']);
	});

	it('records any other place by its name; the name of a location means that location', () => {
		const away = play({ locationName: ' At Alex’s ' });
		expect([away.locationId, away.locationName]).toEqual([null, 'At Alex’s']);
		const own = play({ locationName: 'CELLAR' });
		expect([own.locationId, own.locationName]).toEqual([cellar, 'Cellar']);
		expectDomainError(() => play({ locationName: ' ' }), 'invalid', 'locationName');
		expectDomainError(() => play({ locationId: home, locationName: 'Alex' }), 'invalid', 'locationName');
		const moved = updatePlay(fx.db, fx.a, own.id, { locationName: 'Holiday home' }, NOW);
		expect([moved.locationId, moved.locationName]).toEqual([null, 'Holiday home']);
		expect(updatePlay(fx.db, fx.a, own.id, { note: 'x' }, NOW).locationName).toBe('Holiday home');
		expect(updatePlay(fx.db, fx.a, own.id, { locationId: home }, NOW).locationName).toBe('Home');
		expect(otherPlaces(fx.db, fx.a)).toEqual(['At Alex’s']);
		expect(otherPlaces(fx.db, fx.b)).toEqual([]);
	});

	it('stores date and note', () => {
		const created = play({ playedOn: '2026-12-01', note: 'Won by a whisker' });
		expect(created.playedOn).toBe('2026-12-01');
		expect(created.note).toBe('Won by a whisker');
	});

	it('also accepts today and, in the Berlin evening, the Berlin day', () => {
		expect(play({ playedOn: '2026-12-18' }).playedOn).toBe('2026-12-18');
		const lateUtc = new Date('2026-12-18T23:30:00Z');
		expect(play({ playedOn: '2026-12-19' }, fx.a, lateUtc).playedOn).toBe('2026-12-19');
	});

	it('rejects a date after today and a date that is not a calendar day', () => {
		expectDomainError(() => play({ playedOn: '2026-12-19' }), 'invalid', 'playedOn');
		expectDomainError(
			() => play({ playedOn: '2026-12-20' }, fx.a, new Date('2026-12-18T23:30:00Z')),
			'invalid',
			'playedOn'
		);
		expectDomainError(() => play({ playedOn: '2026-02-30' }), 'invalid', 'playedOn');
		expect(count('plays')).toBe(0);
	});

	it('checks shape and limits of the input', () => {
		expectDomainError(() => play({ note: 'x'.repeat(2001) }), 'invalid', 'note');
		expectDomainError(() => play({ requestId: 'short' }), 'invalid', 'requestId');
		expectDomainError(() => play({ gameId: 0 }), 'invalid', 'gameId');
		expectDomainError(() => play({ extra: 1 } as unknown as PlayInput), 'invalid', 'extra');
		expectDomainError(() => createPlay(fx.db, fx.a, null as unknown as PlayInput, NOW), 'invalid');
	});

	it('finds only games, locations and players of its own account', () => {
		const other = createPlayer(fx.db, fx.b, 'Other');
		expectDomainError(() => play({ gameId: gameB.id }), 'not_found', 'gameId');
		expectDomainError(() => play({ gameId: 99999 }), 'not_found', 'gameId');
		expectDomainError(() => play({ locationId: homeB }), 'not_found', 'locationId');
		expectDomainError(() => play({ playerIds: [other] }), 'not_found', 'playerIds');
		expectDomainError(() => play({ playerIds: [99999] }), 'not_found', 'playerIds');
		expect(count('plays')).toBe(0);
		expect(play({ gameId: gameB.id }, fx.b).game.title).toBe('Catan');
	});

	describe('requestId', () => {
		it('returns the same play when repeated and creates only one row', () => {
			const first = play({ requestId: 'request-1' });
			const again = play({ requestId: 'request-1' });
			expect(again).toEqual(first);
			expect(again.id).toBe(first.id);
			expect(count('plays')).toBe(1);
		});

		it('returns the stored play unchanged, even if the other details differ', () => {
			const first = play({ requestId: 'request-1', playedOn: '2026-12-01', note: 'First' });
			const other = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
			const again = play({
				requestId: 'request-1',
				gameId: other.id,
				playedOn: '2026-12-02',
				locationId: cellar,
				note: 'Second',
				newPlayers: ['New']
			});
			expect(again).toEqual(first);
			expect(count('plays')).toBe(1);
			expect(playerNames()).toEqual([]);
		});

		it('rejects formally wrong input even when repeated', () => {
			play({ requestId: 'request-1' });
			expectDomainError(() => play({ requestId: 'request-1', playedOn: 'yesterday' }), 'invalid', 'playedOn');
		});

		it('returns the stored state, even if the play has been changed in the meantime', () => {
			const first = play({ requestId: 'request-1' });
			const edited = updatePlay(fx.db, fx.a, first.id, { note: 'Later' });
			expect(play({ requestId: 'request-1' })).toEqual(edited);
		});

		it('creates a new play on every call without a requestId', () => {
			const first = play();
			const second = play();
			expect(second.id).not.toBe(first.id);
			expect(count('plays')).toBe(2);
		});

		it('applies only within its own account', () => {
			const mine = play({ requestId: 'request-1' });
			const theirs = play({ gameId: gameB.id, requestId: 'request-1' }, fx.b);
			expect(theirs.id).not.toBe(mine.id);
			expect(theirs.game.title).toBe('Catan');
			expect(listPlays(fx.db, fx.a, {})).toEqual([mine]);
			expect(play({ requestId: 'request-1' })).toEqual(mine);
		});
	});

	it('allows plays for archived games, at the location they have kept', () => {
		const archived = archiveGame(fx.db, fx.a, azul.id);
		expect(archived.locationId).toBe(home);
		const created = play();
		expect(created.game).toEqual({ id: azul.id, title: 'Azul' });
		expect([created.locationId, created.locationName]).toEqual([home, 'Home']);
		expect(play({ locationId: cellar }).locationName).toBe('Cellar');
	});

	it('records no location for an archived game whose location was deleted', () => {
		const stored = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
		archiveGame(fx.db, fx.a, stored.id);
		deleteLocation(fx.db, fx.a, cellar);
		expect(getGame(fx.db, fx.a, stored.id).locationId).toBeNull();
		const created = play({ gameId: stored.id });
		expect([created.locationId, created.locationName]).toEqual([null, null]);
	});

	describe('Players', () => {
		it('takes existing players, sorted by name with umlauts next to their base letter', () => {
			const zoe = createPlayer(fx.db, fx.a, 'Zoë');
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const aenne = createPlayer(fx.db, fx.a, 'Änne');
			const created = play({ playerIds: [zoe, anna, aenne] });
			expect(created.players).toEqual([
				{ id: anna, name: 'Anna' },
				{ id: aenne, name: 'Änne' },
				{ id: zoe, name: 'Zoë' }
			]);
		});

		it('counts players chosen twice once', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna, anna] });
			expect(created.players).toEqual([{ id: anna, name: 'Anna' }]);
			expect(count('play_players')).toBe(1);
		});

		it('matches newPlayers to the existing player through textKey', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ newPlayers: ['anna'] });
			expect(created.players).toEqual([{ id: anna, name: 'Anna' }]);
			expect(playerNames()).toEqual(['Anna']);
		});

		it('creates new players, only once per name, and trims them', () => {
			const created = play({ newPlayers: ['  Zoë ', 'zoë', 'Ben'] });
			expect(names(created)).toEqual(['Ben', 'Zoë']);
			expect(playerNames()).toEqual(['Ben', 'Zoë']);
		});

		it('counts a player once who appears as an id and as a new name', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna], newPlayers: ['ANNA', 'Anna'] });
			expect(created.players).toEqual([{ id: anna, name: 'Anna' }]);
			expect(playerNames()).toEqual(['Anna']);
		});

		it('creates new players only in its own account and keeps equal names apart', () => {
			const annaB = createPlayer(fx.db, fx.b, 'Anna');
			const created = play({ newPlayers: ['Anna'] });
			expect(created.players[0].id).not.toBe(annaB);
			expect(playerNames(fx.b)).toEqual(['Anna']);
			expect(listPlayers(fx.db, fx.b)[0].id).toBe(annaB);
		});

		const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
		const tooMany = 'A play can have at most 999 players.';

		it('allows at most 999 different players per play', () => {
			const ids = many('P', 30).map((name) => createPlayer(fx.db, fx.a, name));
			const full = play({ playerIds: ids, newPlayers: many('N', 969), winners: many('N', 969) });
			expect(full.players).toHaveLength(999);
			expect(full.winners).toHaveLength(969);
			const refused = expectDomainError(
				() => play({ playerIds: ids, newPlayers: many('M', 970) }),
				'invalid',
				'newPlayers'
			);
			expect(refused.message).toBe(tooMany);
			expect(playerNames().some((name) => name.startsWith('M'))).toBe(false);
			// Duplicate names and ids count once.
			expect(play({ playerIds: ids, newPlayers: ['p1', 'P2', 'X'] }).players).toHaveLength(31);
		});

		it('counts players, new players and guests together, when logging and when changing', () => {
			const ids = many('P', 400).map((name) => createPlayer(fx.db, fx.a, name));
			const table = { playerIds: ids, newPlayers: many('N', 300), guests: many('G', 299) };
			const created = play(table);
			expect([created.players.length, created.guests.length]).toEqual([700, 299]);
			const over = { ...table, guests: many('G', 300) };
			for (const change of [() => play(over), () => updatePlay(fx.db, fx.a, created.id, over, NOW)]) {
				expect(expectDomainError(change, 'invalid', 'guests').message).toBe(tooMany);
			}
			// A change that names only one of the lists counts what the play has of the other.
			expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { guests: many('G', 300) }, NOW), 'invalid', 'guests');
			expect(updatePlay(fx.db, fx.a, created.id, table, NOW).guests).toHaveLength(299);
		});

		it('still allows only 50 players who can explain a game', () => {
			expectDomainError(() => updateGame(fx.db, fx.a, azul.id, { newExplainers: many('E', 51) }), 'invalid', 'newExplainers');
		});

		it('leaves no new player behind if the input fails', () => {
			expectDomainError(() => play({ newPlayers: ['New'], locationId: homeB }), 'not_found', 'locationId');
			expectDomainError(() => play({ newPlayers: ['New'], gameId: gameB.id }), 'not_found', 'gameId');
			expectDomainError(() => play({ newPlayers: ['New'], playedOn: '2099-01-01' }), 'invalid', 'playedOn');
			expectDomainError(() => play({ newPlayers: ['New'], playerIds: [99999] }), 'not_found', 'playerIds');
			expectDomainError(() => play({ newPlayers: ['New', ''] }), 'invalid', 'newPlayers');
			expect(playerNames()).toEqual([]);
		});

		it('leaves neither players nor a play behind even after an error following their creation', () => {
			fx.db.exec(
				`CREATE TRIGGER fail_play_players BEFORE INSERT ON play_players
				 BEGIN SELECT RAISE(ABORT, 'Disruption'); END`
			);
			expect(() => play({ newPlayers: ['New'], note: 'x' })).toThrow('Disruption');
			expect(playerNames()).toEqual([]);
			expect(count('plays')).toBe(0);
		});
	});

	describe('Name of the location', () => {
		it('stays in old plays if the location is renamed later', () => {
			const old = play();
			renameLocation(fx.db, fx.a, home, 'Living room');
			expect(listPlays(fx.db, fx.a, {})).toEqual([old]);
			expect(listPlays(fx.db, fx.a, {})[0].locationName).toBe('Home');
			expect(play().locationName).toBe('Living room');
		});

		it('stays in old plays if the game moves', () => {
			const old = play();
			updateGame(fx.db, fx.a, azul.id, { locationId: cellar });
			expect(listPlays(fx.db, fx.a, {})).toEqual([old]);
			expect(play().locationName).toBe('Cellar');
		});

		it('stays in old plays if the location is deleted; the id goes away', () => {
			const moved = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
			const old = play({ gameId: moved.id });
			expect([old.locationId, old.locationName]).toEqual([cellar, 'Cellar']);
			updateGame(fx.db, fx.a, moved.id, { locationId: home });
			deleteLocation(fx.db, fx.a, cellar);
			const [after] = listPlays(fx.db, fx.a, { gameId: moved.id });
			expect(after).toEqual({ ...old, locationId: null });
			expect(after.locationName).toBe('Cellar');
		});
	});
});

describe('listPlays', () => {
	it('returns the newest plays first, on the same day the one logged last', () => {
		const old = play({ playedOn: '2026-11-01' });
		const early = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-02T08:00:00Z'));
		const late = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-02T09:00:00Z'));
		const newest = play({ playedOn: '2026-12-05' }, fx.a, new Date('2026-12-05T07:00:00Z'));
		expect(listPlays(fx.db, fx.a, {}).map((p) => p.id)).toEqual([newest.id, late.id, early.id, old.id]);
	});

	it('goes by the time of logging, not by the order of the ids', () => {
		const first = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-10T12:00:00Z'));
		const second = play({ playedOn: '2026-12-01' }, fx.a, new Date('2026-12-02T12:00:00Z'));
		expect(listPlays(fx.db, fx.a, {}).map((p) => p.id)).toEqual([first.id, second.id]);
	});

	it('sorts by id for the same day and the same time, newest first', () => {
		const first = play({ playedOn: '2026-12-01' });
		const second = play({ playedOn: '2026-12-01' });
		expect(listPlays(fx.db, fx.a, {}).map((p) => p.id)).toEqual([second.id, first.id]);
	});

	it('filters by game', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		const one = play();
		const two = play({ gameId: catan.id });
		expect(listPlays(fx.db, fx.a, { gameId: azul.id })).toEqual([one]);
		expect(listPlays(fx.db, fx.a, { gameId: catan.id })).toEqual([two]);
	});

	it('filters by period, both limits included', () => {
		for (const day of ['2026-11-30', '2026-12-01', '2026-12-10', '2026-12-11']) play({ playedOn: day });
		const days = (q: Parameters<typeof listPlays>[2]) =>
			listPlays(fx.db, fx.a, q).map((p) => p.playedOn);
		expect(days({ from: '2026-12-01', to: '2026-12-10' })).toEqual(['2026-12-10', '2026-12-01']);
		expect(days({ from: '2026-12-10' })).toEqual(['2026-12-11', '2026-12-10']);
		expect(days({ to: '2026-12-01' })).toEqual(['2026-12-01', '2026-11-30']);
		expect(days({ from: '2026-12-10', to: '2026-12-01' })).toEqual([]);
	});

	it('limits the number: 100 by default, at most 500', () => {
		for (let i = 0; i < 101; i++) play();
		expect(listPlays(fx.db, fx.a, {})).toHaveLength(100);
		expect(listPlays(fx.db, fx.a, { limit: 101 })).toHaveLength(101);
		expect(listPlays(fx.db, fx.a, { limit: 2 })).toHaveLength(2);
		expect(listPlays(fx.db, fx.a, { limit: 500 })).toHaveLength(101);
		expectDomainError(() => listPlays(fx.db, fx.a, { limit: 501 }), 'invalid', 'limit');
		expectDomainError(() => listPlays(fx.db, fx.a, { limit: 0 }), 'invalid', 'limit');
		expectDomainError(() => listPlays(fx.db, fx.a, { limit: 1.5 }), 'invalid', 'limit');
	});

	it('lists the players for each play', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const ben = createPlayer(fx.db, fx.a, 'Ben');
		play({ playerIds: [ben, anna] });
		play();
		const [empty, full] = listPlays(fx.db, fx.a, {});
		expect(empty.players).toEqual([]);
		expect(names(full)).toEqual(['Anna', 'Ben']);
	});

	it('shows only the plays of its own account', () => {
		const mine = play();
		const theirs = play({ gameId: gameB.id }, fx.b);
		expect(listPlays(fx.db, fx.a, {})).toEqual([mine]);
		expect(listPlays(fx.db, fx.b, {})).toEqual([theirs]);
		expectDomainError(() => listPlays(fx.db, fx.a, { gameId: gameB.id }), 'not_found', 'gameId');
		expectDomainError(() => listPlays(fx.db, fx.a, { gameId: 99999 }), 'not_found', 'gameId');
	});

	it('checks the filters', () => {
		expectDomainError(() => listPlays(fx.db, fx.a, { from: '2026-02-30' }), 'invalid', 'from');
		expectDomainError(() => listPlays(fx.db, fx.a, { to: 'today' }), 'invalid', 'to');
		expectDomainError(
			() => listPlays(fx.db, fx.a, { nope: 1 } as unknown as Parameters<typeof listPlays>[2]),
			'invalid',
			'nope'
		);
	});
});

describe('countPlays', () => {
	it('counts all plays that match the filters, regardless of the limit', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		for (const day of ['2026-11-30', '2026-12-01', '2026-12-10', '2026-12-11']) play({ playedOn: day });
		play({ gameId: catan.id, playedOn: '2026-12-05' });
		expect(countPlays(fx.db, fx.a, {})).toBe(5);
		expect(countPlays(fx.db, fx.a, { gameId: azul.id })).toBe(4);
		expect(countPlays(fx.db, fx.a, { gameId: catan.id })).toBe(1);
		expect(countPlays(fx.db, fx.a, { from: '2026-12-01', to: '2026-12-10' })).toBe(3);
		expect(countPlays(fx.db, fx.a, { from: '2026-12-10', to: '2026-12-01' })).toBe(0);
		expect(countPlays(fx.db, fx.a, { gameId: azul.id, from: '2026-12-10' })).toBe(2);
		// The limit shortens the list, not the count.
		expect(countPlays(fx.db, fx.a, { limit: 2 })).toBe(5);
		expect(listPlays(fx.db, fx.a, { limit: 2 })).toHaveLength(2);
	});

	it('counts more than the default of 100 plays', () => {
		for (let i = 0; i < 101; i++) play();
		expect(listPlays(fx.db, fx.a, {})).toHaveLength(100);
		expect(countPlays(fx.db, fx.a, {})).toBe(101);
	});

	it('counts the same plays that listPlays returns with a large limit', () => {
		for (const day of ['2026-11-30', '2026-12-01', '2026-12-10']) play({ playedOn: day });
		for (const query of [{}, { from: '2026-12-01' }, { to: '2026-12-01' }, { gameId: azul.id, from: '2026-12-10' }]) {
			expect(countPlays(fx.db, fx.a, query)).toBe(listPlays(fx.db, fx.a, { ...query, limit: 500 }).length);
		}
	});

	it('checks the filters like listPlays and sees only its own account', () => {
		play();
		play({ gameId: azul.id }, fx.a);
		expect(countPlays(fx.db, fx.b, {})).toBe(0);
		expectDomainError(() => countPlays(fx.db, fx.a, { gameId: gameB.id }), 'not_found', 'gameId');
		expectDomainError(() => countPlays(fx.db, fx.a, { gameId: 9999 }), 'not_found', 'gameId');
		expectDomainError(() => countPlays(fx.db, fx.a, { from: 'yesterday' }), 'invalid', 'from');
		expectDomainError(() => countPlays(fx.db, fx.a, { limit: 501 }), 'invalid', 'limit');
		expectDomainError(() => countPlays(fx.db, fx.a, { bogus: 1 } as never), 'invalid', 'bogus');
	});
});

describe('updatePlay', () => {
	it('changes only the given details', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playedOn: '2026-12-01', note: 'Old', playerIds: [anna] });
		const updated = updatePlay(fx.db, fx.a, created.id, { note: 'New' });
		expect(updated).toEqual({ ...created, note: 'New' });
		expect(listPlays(fx.db, fx.a, {})).toEqual([updated]);
		expect(updatePlay(fx.db, fx.a, created.id, {}).note).toBe('New');
		expect(updatePlay(fx.db, fx.a, created.id, { note: undefined }).note).toBe('New');
		expect(updatePlay(fx.db, fx.a, created.id, { note: null }).note).toBeNull();
	});

	it('changes date and game', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		const created = play({ playedOn: '2026-12-01' });
		const updated = updatePlay(fx.db, fx.a, created.id, { playedOn: '2026-11-30', gameId: catan.id });
		expect(updated.playedOn).toBe('2026-11-30');
		expect(updated.game).toEqual({ id: catan.id, title: 'Catan' });
	});

	it('checks the date as when logging', () => {
		const created = play();
		const change = (playedOn: string, now = NOW) =>
			updatePlay(fx.db, fx.a, created.id, { playedOn }, now);
		expectDomainError(() => change('2026-12-19'), 'invalid', 'playedOn');
		expectDomainError(() => change('2026-02-30'), 'invalid', 'playedOn');
		expect(listPlays(fx.db, fx.a, {})[0].playedOn).toBe('2026-12-18');
		expect(change('2026-12-19', new Date('2026-12-18T23:30:00Z')).playedOn).toBe('2026-12-19');
	});

	it('without a given time takes the current time as the measure for “today”', () => {
		const created = play({ playedOn: '2026-01-01' });
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { playedOn: '2999-01-01' }),
			'invalid',
			'playedOn'
		);
	});

	describe('Players', () => {
		it('replaces the list with playerIds and newPlayers together', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const ben = createPlayer(fx.db, fx.a, 'Ben');
			const created = play({ playerIds: [anna] });
			const updated = updatePlay(fx.db, fx.a, created.id, { playerIds: [ben], newPlayers: ['Cleo', 'ben'] });
			expect(names(updated)).toEqual(['Ben', 'Cleo']);
			expect(playerNames()).toEqual(['Anna', 'Ben', 'Cleo']);
		});

		it('also replaces the list if only newPlayers is given', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna] });
			expect(names(updatePlay(fx.db, fx.a, created.id, { newPlayers: ['anna', 'Ben'] }))).toEqual([
				'Anna',
				'Ben'
			]);
		});

		it('empties the list with an empty list and leaves it untouched if nothing is given', () => {
			const anna = createPlayer(fx.db, fx.a, 'Anna');
			const created = play({ playerIds: [anna] });
			expect(names(updatePlay(fx.db, fx.a, created.id, { note: 'x' }))).toEqual(['Anna']);
			expect(updatePlay(fx.db, fx.a, created.id, { playerIds: [] }).players).toEqual([]);
			expect(count('play_players')).toBe(0);
		});

		it('takes only players of its own account and at most 999', () => {
			const other = createPlayer(fx.db, fx.b, 'Other');
			const created = play();
			expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { playerIds: [other] }), 'not_found', 'playerIds');
			expectDomainError(
				() =>
					updatePlay(fx.db, fx.a, created.id, {
						newPlayers: Array.from({ length: 1000 }, (_, i) => `P${i}`)
					}),
				'invalid',
				'newPlayers'
			);
			expect(playerNames()).toEqual([]);
		});
	});

	describe('Location', () => {
		it('takes over id and current name of the new location on a change', () => {
			const created = play();
			const moved = updatePlay(fx.db, fx.a, created.id, { locationId: cellar });
			expect([moved.locationId, moved.locationName]).toEqual([cellar, 'Cellar']);
			const cleared = updatePlay(fx.db, fx.a, created.id, { locationId: null });
			expect([cleared.locationId, cleared.locationName]).toEqual([null, null]);
			renameLocation(fx.db, fx.a, home, 'Living room');
			const back = updatePlay(fx.db, fx.a, created.id, { locationId: home });
			expect([back.locationId, back.locationName]).toEqual([home, 'Living room']);
		});

		it('keeps the old name as long as the location does not change', () => {
			const created = play();
			renameLocation(fx.db, fx.a, home, 'Living room');
			expect(updatePlay(fx.db, fx.a, created.id, { note: 'x' }).locationName).toBe('Home');
			const same = updatePlay(fx.db, fx.a, created.id, { locationId: home });
			expect([same.locationId, same.locationName]).toEqual([home, 'Home']);
		});

		describe('after the location was deleted', () => {
			let created: Play;
			beforeEach(() => {
				const moved = createGame(fx.db, fx.a, { title: 'Catan', locationId: cellar });
				created = play({ gameId: moved.id });
				updateGame(fx.db, fx.a, moved.id, { locationId: home });
				deleteLocation(fx.db, fx.a, cellar);
			});

			it('a change without locationId changes neither id nor name', () => {
				const updated = updatePlay(fx.db, fx.a, created.id, { note: 'x' });
				expect([updated.locationId, updated.locationName]).toEqual([null, 'Cellar']);
				expect(updatePlay(fx.db, fx.a, created.id, {}).locationName).toBe('Cellar');
				expect(updatePlay(fx.db, fx.a, created.id, { locationId: undefined }).locationName).toBe('Cellar');
			});

			it('locationId: null also empties the name', () => {
				const updated = updatePlay(fx.db, fx.a, created.id, { locationId: null });
				expect([updated.locationId, updated.locationName]).toEqual([null, null]);
				expect(listPlays(fx.db, fx.a, {})[0].locationName).toBeNull();
			});

			it('a new location replaces the old name', () => {
				const updated = updatePlay(fx.db, fx.a, created.id, { locationId: home });
				expect([updated.locationId, updated.locationName]).toEqual([home, 'Home']);
			});
		});

		it('takes only locations of its own account', () => {
			const created = play();
			expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { locationId: homeB }), 'not_found', 'locationId');
		});
	});

	it('finds only its own plays and its own games', () => {
		const mine = play();
		const theirs = play({ gameId: gameB.id }, fx.b);
		expectDomainError(() => updatePlay(fx.db, fx.a, theirs.id, { note: 'x' }), 'not_found');
		expectDomainError(() => updatePlay(fx.db, fx.a, 99999, { note: 'x' }), 'not_found');
		// An invalid change reveals nothing about other people’s plays either.
		expectDomainError(() => updatePlay(fx.db, fx.a, theirs.id, { note: 5 as unknown as string }), 'not_found');
		expectDomainError(() => updatePlay(fx.db, fx.a, mine.id, { gameId: gameB.id }), 'not_found', 'gameId');
		expect(listPlays(fx.db, fx.b, {})).toEqual([theirs]);
		expect(listPlays(fx.db, fx.a, {})).toEqual([mine]);
	});

	it('rejects unknown fields and the requestId', () => {
		const created = play({ requestId: 'request-1' });
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { requestId: 'request-2' } as unknown as PlayPatch),
			'invalid',
			'requestId'
		);
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { nope: 1 } as unknown as PlayPatch),
			'invalid',
			'nope'
		);
		expectDomainError(() => updatePlay(fx.db, fx.a, created.id, { note: 'x'.repeat(2001) }), 'invalid', 'note');
		expect(play({ requestId: 'request-1' }).id).toBe(created.id);
	});

	it('changes nothing after an error and creates no player', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playerIds: [anna], note: 'Old' });
		expectDomainError(
			() => updatePlay(fx.db, fx.a, created.id, { note: 'New', newPlayers: ['New'], locationId: homeB }),
			'not_found',
			'locationId'
		);
		fx.db.exec(
			`CREATE TRIGGER fail_play_players BEFORE INSERT ON play_players
			 BEGIN SELECT RAISE(ABORT, 'Disruption'); END`
		);
		expect(() => updatePlay(fx.db, fx.a, created.id, { note: 'New', newPlayers: ['New'] })).toThrow('Disruption');
		fx.db.exec('DROP TRIGGER fail_play_players');
		expect(listPlays(fx.db, fx.a, {})).toEqual([created]);
		expect(playerNames()).toEqual(['Anna']);
	});
});

describe('how a play went', () => {
	const went = ({ outcome, outcomeReasons }: Play) => [outcome, outcomeReasons];

	it('stores the answer, and reasons once and in a fixed order', () => {
		expect(went(play({ outcome: 'great' }))).toEqual(['great', []]);
		expect(went(play({ outcome: 'didnt_fit' }))).toEqual(['didnt_fit', []]);
		const created = play({ outcome: 'didnt_fit', outcomeReasons: ['too_long', 'too_many_players', 'too_long'] });
		expect(went(created)).toEqual(['didnt_fit', ['too_many_players', 'too_long']]);
		expect(listPlays(fx.db, fx.a, {})).toContainEqual(created);
	});

	it('accepts only the fixed values', () => {
		expectDomainError(() => play({ outcome: 'bad' as 'great' }), 'invalid', 'outcome');
		expectDomainError(() => play({ outcome: 'didnt_fit', outcomeReasons: ['boring' as 'too_long'] }), 'invalid', 'outcomeReasons');
		expectDomainError(() => play({ outcome: 'didnt_fit', outcomeReasons: 'too_long' as unknown as [] }), 'invalid', 'outcomeReasons');
		expect(count('plays')).toBe(0);
	});

	it('accepts reasons only with “didn’t fit”', () => {
		for (const outcome of ['great', 'okay', null, undefined] as const) {
			expectDomainError(() => play({ outcome, outcomeReasons: ['too_long'] }), 'invalid', 'outcomeReasons');
		}
		expect(count('plays')).toBe(0);
		const { id } = play({ outcome: 'okay' });
		expectDomainError(() => updatePlay(fx.db, fx.a, id, { outcomeReasons: ['too_long'] }, NOW), 'invalid', 'outcomeReasons');
		expect(went(listPlays(fx.db, fx.a, {})[0])).toEqual(['okay', []]);
	});

	it('can be added, changed and removed later', () => {
		const { id } = play();
		const change = (patch: PlayPatch) => went(updatePlay(fx.db, fx.a, id, patch, NOW));
		expect(change({ outcome: 'great' })).toEqual(['great', []]);
		expect(change({ outcome: 'didnt_fit', outcomeReasons: ['wrong_group'] })).toEqual(['didnt_fit', ['wrong_group']]);
		expect(change({ outcomeReasons: ['wrong_mood', 'too_complicated'] })).toEqual(['didnt_fit', ['too_complicated', 'wrong_mood']]);
		expect(change({ outcomeReasons: [] })).toEqual(['didnt_fit', []]);
		expect(change({ outcome: null })).toEqual([null, []]);
	});

	it.each(['great', 'okay', null] as const)('drops the reasons when the answer changes to %s', (outcome) => {
		const { id } = play({ outcome: 'didnt_fit', outcomeReasons: ['too_long'] });
		expect(went(updatePlay(fx.db, fx.a, id, { outcome }, NOW))).toEqual([outcome, []]);
		// They do not come back either.
		expect(went(updatePlay(fx.db, fx.a, id, { outcome: 'didnt_fit' }, NOW))).toEqual(['didnt_fit', []]);
	});

	it('stays as it is if something else changes or the same answer is given again', () => {
		const { id } = play({ outcome: 'didnt_fit', outcomeReasons: ['too_long'] });
		for (const patch of [{ note: 'Late' }, { gameId: azul.id, playerIds: [] }, { outcome: 'didnt_fit' }] as PlayPatch[]) {
			expect(went(updatePlay(fx.db, fx.a, id, patch, NOW))).toEqual(['didnt_fit', ['too_long']]);
		}
	});

	it('cannot be seen or changed by another account', () => {
		const { id } = play({ outcome: 'great' });
		expectDomainError(() => updatePlay(fx.db, fx.b, id, { outcome: null }, NOW), 'not_found');
		expect(listPlays(fx.db, fx.b, {})).toEqual([]);
		expect(listPlays(fx.db, fx.a, {})[0].outcome).toBe('great');
	});
});

describe('who won', () => {
	let pandemic: Game;
	let anna: number;
	let ben: number;
	beforeEach(() => {
		pandemic = createGame(fx.db, fx.a, { title: 'Pandemic', locationId: home, mode: 'cooperative' });
		anna = createPlayer(fx.db, fx.a, 'Anna');
		ben = createPlayer(fx.db, fx.a, 'Ben');
	});
	const result = ({ winners, won }: Play) => [winners, won];
	const change = (id: number, patch: PlayPatch) => result(updatePlay(fx.db, fx.a, id, patch, NOW));
	const stored = (id: number) => result(listPlays(fx.db, fx.a, {}).find((one) => one.id === id)!);

	it('records one or several people of the play, guests and new players included', () => {
		expect(result(play({ playerIds: [anna, ben] }))).toEqual([[], null]);
		expect(result(play({ playerIds: [anna, ben], winners: [' ANNA '] }))).toEqual([['Anna'], null]);
		const created = play({ playerIds: [ben], newPlayers: ['Cem'], guests: ['Jonas', 'Eva'], winners: ['Jonas', 'cem', 'jonas'] });
		expect(result(created)).toEqual([['Cem', 'Jonas'], null]);
		expect(listPlays(fx.db, fx.a, {})).toContainEqual(created);
	});

	it('takes nobody who is not in the play, and then saves nothing', () => {
		createPlayer(fx.db, fx.b, 'Zoe');
		for (const winner of ['Ben', 'Zoe', 'Nobody']) {
			expectDomainError(() => play({ playerIds: [anna], newPlayers: ['Cem'], winners: [winner] }), 'invalid', 'winners');
		}
		expect(count('plays')).toBe(0);
		expect(playerNames()).toEqual(['Anna', 'Ben']);
		const { id } = play({ playerIds: [anna, ben], winners: ['Anna'] });
		expectDomainError(() => change(id, { winners: ['Jonas'] }), 'invalid', 'winners');
		expectDomainError(() => change(id, { playerIds: [ben], winners: ['Anna'] }), 'invalid', 'winners');
		expect(stored(id)).toEqual([['Anna'], null]);
	});

	it('checks the shape', () => {
		expectDomainError(() => play({ playerIds: [anna], winners: 'Anna' as unknown as [] }), 'invalid', 'winners');
		expectDomainError(() => play({ playerIds: [anna], winners: [''] }), 'invalid', 'winners');
		expectDomainError(() => play({ gameId: pandemic.id, won: 'yes' as unknown as true }), 'invalid', 'won');
	});

	it('can be added, changed and removed later, and stays with every other change', () => {
		const { id } = play({ playerIds: [anna, ben], guests: ['Jonas'] });
		expect(change(id, { winners: ['Jonas'] })).toEqual([['Jonas'], null]);
		expect(change(id, { winners: ['Ben', 'Jonas'] })).toEqual([['Ben', 'Jonas'], null]);
		for (const patch of [{ note: 'Late' }, { gameId: azul.id }, { won: null }, { newPlayers: ['Cem'], playerIds: [anna, ben] }] as PlayPatch[]) {
			expect(change(id, patch)).toEqual([['Ben', 'Jonas'], null]);
		}
		expect(change(id, { winners: [] })).toEqual([[], null]);
	});

	it('whoever is taken off the play has not won it either', () => {
		const { id } = play({ playerIds: [anna, ben], guests: ['Jonas', 'Eva'], winners: ['Anna', 'Ben', 'Jonas'] });
		expect(change(id, { playerIds: [ben] })).toEqual([['Ben', 'Jonas'], null]);
		expect(change(id, { guests: ['Eva'] })).toEqual([['Ben'], null]);
		expect(change(id, { playerIds: [] })).toEqual([[], null]);
		// They do not win again by coming back.
		expect(change(id, { playerIds: [anna, ben] })).toEqual([[], null]);
	});

	it('follows a guest who becomes a player, and a new name', () => {
		const { id } = play({ guests: ['Jonas'], winners: ['Jonas'] });
		expect(change(id, { newPlayers: ['Jonas'], guests: [] })).toEqual([['Jonas'], null]);
		const { players } = listPlays(fx.db, fx.a, {})[0];
		renamePlayer(fx.db, fx.a, players[0].id, 'Jonathan');
		expect(stored(id)).toEqual([['Jonathan'], null]);
	});

	it('a cooperative game is won or lost together, which differs from no answer', () => {
		const coop = { gameId: pandemic.id, playerIds: [anna, ben] };
		expect(result(play(coop))).toEqual([[], null]);
		expect(result(play({ ...coop, won: false, winners: [] }))).toEqual([[], false]);
		const { id } = play({ ...coop, won: true });
		expect(change(id, { playerIds: [] })).toEqual([[], true]);
		expect(change(id, { won: false })).toEqual([[], false]);
		expect(change(id, { won: null })).toEqual([[], null]);
	});

	it('names winners only without, and “won” only with a cooperative game', () => {
		expectDomainError(() => play({ gameId: pandemic.id, playerIds: [anna], winners: ['Anna'] }), 'invalid', 'winners');
		for (const mode of ['competitive', 'teams', null] as const) {
			updateGame(fx.db, fx.a, azul.id, { mode });
			for (const won of [true, false]) expectDomainError(() => play({ won }), 'invalid', 'won');
		}
		const { id } = play({ playerIds: [anna] });
		expectDomainError(() => change(id, { won: true }), 'invalid', 'won');
		expectDomainError(() => change(id, { gameId: pandemic.id, winners: ['Anna'] }), 'invalid', 'winners');
	});

	it('keeps what was recorded when only the mode of the game changes, and it can still be corrected', () => {
		const single = play({ playerIds: [anna, ben], winners: ['Anna'] }).id;
		const together = play({ gameId: pandemic.id, playerIds: [anna], won: false }).id;
		const open = play({ playerIds: [anna] }).id;
		updateGame(fx.db, fx.a, azul.id, { mode: 'cooperative' });
		updateGame(fx.db, fx.a, pandemic.id, { mode: 'competitive' });
		expect(stored(single)).toEqual([['Anna'], null]);
		expect(stored(together)).toEqual([[], false]);
		expect(change(single, { note: 'Late', gameId: azul.id })).toEqual([['Anna'], null]);
		expect(change(single, { winners: ['Ben'] })).toEqual([['Ben'], null]);
		expect(change(together, { won: true })).toEqual([[], true]);
		// The answer that fits the new mode replaces the old one; a play without one follows the mode.
		expect(change(single, { won: true })).toEqual([[], true]);
		expect(change(together, { winners: ['Anna'] })).toEqual([['Anna'], null]);
		expectDomainError(() => change(open, { winners: ['Anna'] }), 'invalid', 'winners');
		expect(change(open, { won: false })).toEqual([[], false]);
	});

	it('a different game keeps the result only if it is won in the same way', () => {
		const chess = createGame(fx.db, fx.a, { title: 'Chess', locationId: home, mode: 'competitive' });
		const forbidden = createGame(fx.db, fx.a, { title: 'Forbidden Island', locationId: home, mode: 'cooperative' });
		const { id } = play({ playerIds: [anna], winners: ['Anna'] });
		expect(change(id, { gameId: chess.id })).toEqual([['Anna'], null]);
		expect(change(id, { gameId: pandemic.id })).toEqual([[], null]);
		expect(change(id, { won: true })).toEqual([[], true]);
		expect(change(id, { gameId: forbidden.id })).toEqual([[], true]);
		expect(change(id, { gameId: chess.id })).toEqual([[], null]);
		expect(change(id, { gameId: forbidden.id })).toEqual([[], null]);
		expect(change(id, { gameId: chess.id, winners: ['Anna'] })).toEqual([['Anna'], null]);
	});

	it('cannot be seen or changed by another account', () => {
		const { id } = play({ playerIds: [anna], winners: ['Anna'] });
		expectDomainError(() => updatePlay(fx.db, fx.b, id, { winners: [] }, NOW), 'not_found');
		expect(listPlays(fx.db, fx.b, {})).toEqual([]);
		expect(stored(id)).toEqual([['Anna'], null]);
	});
});

describe('deletePlay', () => {
	it('deletes the play with its links and leaves the players in place', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playerIds: [anna] });
		const kept = play();
		expect(count('play_players')).toBe(1);
		deletePlay(fx.db, fx.a, created.id);
		expect(listPlays(fx.db, fx.a, {})).toEqual([kept]);
		expect(count('play_players')).toBe(0);
		expect(playerNames()).toEqual(['Anna']);
	});

	it('releases players and game for deletion as soon as no play depends on them', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const created = play({ playerIds: [anna] });
		expectDomainError(() => deletePlayer(fx.db, fx.a, anna), 'conflict');
		deletePlay(fx.db, fx.a, created.id);
		deletePlayer(fx.db, fx.a, anna);
		expect(getGame(fx.db, fx.a, azul.id).title).toBe('Azul');
	});

	it('finds only its own plays', () => {
		const theirs = play({ gameId: gameB.id }, fx.b);
		expectDomainError(() => deletePlay(fx.db, fx.a, theirs.id), 'not_found');
		expectDomainError(() => deletePlay(fx.db, fx.a, 99999), 'not_found');
		expect(listPlays(fx.db, fx.b, {})).toEqual([theirs]);
		deletePlay(fx.db, fx.b, theirs.id);
		expectDomainError(() => deletePlay(fx.db, fx.b, theirs.id), 'not_found');
	});
});

describe('newestPlays', () => {
	it('returns its own plays in the order of listPlays, all of them if wanted', () => {
		play({ gameId: gameB.id }, fx.b);
		for (let i = 0; i < 510; i++) play({ playedOn: `2026-11-${String((i % 30) + 1).padStart(2, '0')}` });
		const all = newestPlays(fx.db, fx.a);
		expect(all).toHaveLength(510);
		expect(all.slice(0, 500)).toEqual(listPlays(fx.db, fx.a, { limit: 500 }));
		expect(newestPlays(fx.db, fx.a, 3)).toEqual(all.slice(0, 3));
	});
});

describe('playDays', () => {
	const play = (gameId: number, playedOn: string, at: string) =>
		createPlay(fx.db, fx.a, { gameId, playedOn }, new Date(at));

	it('names for each day the game of the newest play and how many there were, from the first day on', () => {
		const catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		play(azul.id, '2026-11-30', '2026-12-01T10:00:00Z');
		play(catan.id, '2026-12-06', '2026-12-06T18:00:00Z');
		play(azul.id, '2026-12-06', '2026-12-06T20:00:00Z');
		play(catan.id, '2026-12-01', '2026-12-07T10:00:00Z');
		expect(playDays(fx.db, fx.a, '2026-12-01')).toEqual([
			{ day: '2026-12-06', gameId: azul.id, count: 2 },
			{ day: '2026-12-01', gameId: catan.id, count: 1 }
		]);
	});

	it('knows archived games and never another account', () => {
		play(azul.id, '2026-12-01', '2026-12-01T10:00:00Z');
		archiveGame(fx.db, fx.a, azul.id);
		createPlay(fx.db, fx.b, { gameId: gameB.id, playedOn: '2026-12-02' }, NOW);
		expect(playDays(fx.db, fx.a, '2026-01-01')).toEqual([{ day: '2026-12-01', gameId: azul.id, count: 1 }]);
	});
});
