// [title, players, minutes, motif, colour, best, poor]
const ROWS = [
	['Azul', 2, 4, 30, 45, 'tiles', 2, [2], []], ['Flügelschlag', 1, 5, 40, 70, 'bird', 5, [3], [5]], ['Die Siedler von Catan', 3, 4, 60, 90, 'island', 3, [4], []],
	['Terraforming Mars', 1, 5, 120, 180, 'mars', 3, [3], [5]], ['Codenames', 2, 8, 15, 30, 'agents', 4, [6], [2]], ['Die Crew: Reist gemeinsam zum neunten Planeten', 2, 5, 15, 20, 'planet', 4, [4], []],
	['Kingdomino', 2, 4, 15, 20, 'castle', 1, [2], []], ['Zug um Zug', 2, 5, 30, 60, 'train', 6, [4], []], ['Cascadia', 1, 4, 30, 45, 'mountains', 5, [2], []],
	['Quacksalber von Quedlinburg', 2, 4, 45, 45, 'cauldron', 8, [4], []], ['Splendor', 2, 4, 30, 30, 'gem', 7, [3], []], ['Agricola', 1, 4, 90, 150, 'field', 1, [3], []],
	['Pandemie', 2, 4, 45, 45, 'globe', 2, [4], []], ['Qwixx', 2, 5, 15, 15, 'dice', 6, [3], []], ['Ganz schön clever', 1, 4, 30, 30, 'pencil', 8, [2], [4]],
	['Kakerlaken-Poker', 2, 6, 15, 25, 'crown', 5, [4], [2]], ['Photosynthese', 2, 4, 45, 60, 'tree', 5, [4], []], ['Arler Erde', 1, 2, 60, 120, 'field', 7, [1], []],
	['Carcassonne', 2, 5, 35, 45, 'castle', 3, [2], [5]], ['Brass: Birmingham', 2, 4, 60, 120, 'factory', 4, [3], []], ['Just One', 3, 7, 20, 20, 'meeples', 6, [6], []],
	['Love Letter', 2, 6, 20, 20, 'crown', 6, [4], []], ['Everdell', 1, 4, 40, 80, 'tree', 2, [2], []], ['Skyjo', 2, 8, 30, 30, 'moon', 4, [4], []],
	['Patchwork', 2, 2, 15, 30, 'tiles', 6, [2], []], ['Dixit', 3, 6, 30, 30, 'moon', 8, [5], [3]], ['Mysterium', 2, 7, 42, 42, 'moon', 4, [5], [2]],
	['Hanabi', 2, 5, 25, 25, 'gem', 4, [4], []], ['Tzolk’in', 2, 4, 90, 90, 'pyramid', 5, [4], []], ['Skull King', 2, 8, 30, 30, 'dice', 4, [5], [2]]
];
export const locations = (de) => [{ id: 1, name: de ? 'Zuhause' : 'Home', isMain: true }, { id: 2, name: de ? 'Ferienhaus' : 'Cabin', isMain: false }];
export const people = ['Alex', 'Jonas', 'Mira', 'Samira'].map((name, n) => ({ id: n + 1, name }));
export const games = ROWS.map(([title, minPlayers, maxPlayers, minMinutes, maxMinutes, motif, color, bestPlayers, poorPlayers], n) => ({
	id: n + 1, title, minPlayers, maxPlayers, minMinutes, maxMinutes, motif, color, bestPlayers, poorPlayers, categories: [], tags: [], complexity: 'medium', weight: null, edition: null,
	year: null, description: null, minAge: null, bggRating: null, bggRatedOn: null, bggUrl: null, rulesUrl: null, mode: title === 'Pandemie' ? 'cooperative' : null, feel: [], setupMinutes: null,
	explainMinutes: null, explainerIds: [], note: null, playedBefore: null, estimated: [], expansions: title === 'Flügelschlag' ? [{ id: 1, name: 'Europa' }] : [], locationId: n % 9 === 7 ? 2 : 1,
	locationIds: [n % 9 === 7 ? 2 : 1], imageId: null, archivedAt: null
}));
