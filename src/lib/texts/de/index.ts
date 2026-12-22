// German. Tone and words: “du” for one person, “ihr” for everybody at the table; buttons are infinitives, hints are
// sentences. “Spiel” is the box, “Partie” a play, “Regal” the collection, “Leute” the people (“Personen” after a number).
// Nobody is assumed to be a man, and there are no special characters for it. What people entered themselves (titles,
// names, locations) stays as it is and never gets an ending or a preposition that would have to fit it.
import type { Texts } from '../types.js';
import { access } from './access.js';
import { common, ui } from './common.js';
import { formats } from './formats.js';
import { expansionForm, gameForm } from './game-form.js';
import { count, facts, game, games } from './games.js';
import { about, archive, exporting, labels, locations, more, named, players } from './more.js';
import { pictures } from './pictures.js';
import { diary, playForm, plays } from './plays.js';
import { share, shared } from './share.js';
import { stats } from './stats.js';
import { suggest } from './suggest.js';
import { whatsNew } from './whats-new.js';

const german: Texts = {
	formats,
	ui,
	common,
	count,
	facts,
	games,
	game,
	gameForm,
	expansionForm,
	pictures,
	plays,
	diary,
	playForm,
	suggest,
	stats,
	more,
	named,
	locations,
	players,
	labels,
	archive,
	exporting,
	whatsNew,
	about,
	access,
	share,
	shared
};
export default german;
