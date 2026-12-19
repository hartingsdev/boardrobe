// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** Das Konto der Sitzung oder `null`, wenn niemand angemeldet ist. */
			accountId: number | null;
		}
		interface PageData {
			/** Das angemeldete Konto, auf allen Seiten unter `(app)`. Entwürfe gehören dazu. */
			account?: number;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

declare global {
	interface Window {
		/** Formulare, die vor der Bereitschaft der Seite abgeschickt wurden; `undefined`, sobald sie bereit ist. */
		earlySubmits?: import('#lib/ui/early-submit.js').EarlySubmit[];
		/** Was vor der Bereitschaft der Seite gewählt wurde (src/app.html). */
		earlyChoices?: import('#lib/ui/early-submit.js').EarlyChoice[];
	}
}

export {};
