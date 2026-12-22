import { loadTexts } from '#lib/texts/index.js';
import type { LayoutLoad } from './$types';

// Runs on the server and again in the browser: texts contain functions, so they cannot travel with the page. The browser
// loads the one catalogue as a file of its own instead.
export const load: LayoutLoad = async ({ data }) => ({ language: data.language, texts: await loadTexts(data.language) });
