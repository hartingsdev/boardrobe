import { methodNotAllowed } from '#lib/server/api.js';

// There is no method for a single location: deleting and renaming happen in the web interface.
// The route exists only so that DELETE answers with 405 instead of 404.
export const fallback = methodNotAllowed();
