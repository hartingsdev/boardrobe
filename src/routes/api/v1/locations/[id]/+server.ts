import { methodNotAllowed } from '#lib/server/api.js';

// Es gibt keine Methode für einen einzelnen Standort: gelöscht und umbenannt wird in der Oberfläche.
// Die Route gibt es nur, damit DELETE mit 405 statt mit 404 antwortet.
export const fallback = methodNotAllowed();
