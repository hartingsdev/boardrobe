import { browser } from '$app/env';
import { serverAnsweredIn } from '#lib/games/page-language.js';
import type { LayoutLoad } from './$types';

// Only remembers the language: a link that is merely hovered over runs this as well, so nothing may be reloaded here.
// src/routes/+layout.svelte does that with the next change of page.
export const load: LayoutLoad = ({ data }) => {
	if (browser) serverAnsweredIn(data.language);
	return data;
};
