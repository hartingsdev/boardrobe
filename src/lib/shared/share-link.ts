// Links that show a shelf to people without an account, as far as server and browser share the knowledge. Pure data.
import type { Game, MotifName } from '#lib/shared/types.js';

/** How long a link works, in days, or without an end. */
export const LINK_LIFETIMES = ['7', '30', 'none'] as const;
export type LinkLifetime = (typeof LINK_LIFETIMES)[number];
export const DEFAULT_LINK_LIFETIME: LinkLifetime = '30';

/** Longest note for oneself and longest name for the shared page. */
export const LINK_NOTE_MAX = 60;
export const LINK_NAME_MAX = 40;

/** This many links an account can have; expired ones are deleted. Enough for one per occasion, few enough to keep track of. */
export const MAX_LINKS = 20;

/** Path of the shared page; what follows it is the secret of the link. */
export const SHARED_PATH = '/s/';

/**
 * The secret in what follows `SHARED_PATH`. Slashes at the end do not matter: some programs add one to an address. With
 * anything else behind the secret it is returned as it is, and no link has it.
 */
export const tokenIn = (rest: string): string => /^([^/]+)\/+$/.exec(rest)?.[1] ?? rest;

/**
 * A game as visitors get it. All of this reaches the browser of anybody with the link, so nothing may be added here
 * that the shared page does not show.
 */
export interface SharedGame
	extends Pick<Game, 'title' | 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes' | 'bestPlayers' | 'poorPlayers' | 'imageId'> {
	/** Its position among the shared games, not its id in the account. */
	id: number;
	/** The scene and the colour of its poster, already chosen: they can depend on categories and tags, which stay private. */
	motif: MotifName;
	color: number;
}
