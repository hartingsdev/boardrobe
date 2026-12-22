// English, the reference: its entries decide what every other language has to have (../types.ts).
//
// An entry is a text or a function that returns one. A function takes one value or, for several, an object that names
// them, and returns the whole sentence: which word goes where and what is singular or plural is decided here, not where
// the text is shown. Whatever only a language does inside a sentence (lower case, “and”) stays inside its catalogue.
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

const english = {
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
export default english;
