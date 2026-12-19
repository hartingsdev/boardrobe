import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, route, params }) => {
	// Beides nur gelesen, damit SvelteKit das Konto bei jedem Seitenwechsel neu lädt: In einem anderen
	// Tab kann sich jemand anderes angemeldet haben. Die Suche (Filter) löst dagegen nichts aus.
	void [route.id, params.id];
	return { account: session(locals).accountId };
};
