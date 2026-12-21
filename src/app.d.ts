// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			/** The owner of the account of the session, or `null` when nobody is signed in. */
			owner: import('#lib/server/scope.js').Owner | null;
		}
		interface PageData {
			/** The signed-in account, on all pages under `(app)`. Drafts belong to it. */
			account?: number;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

declare global {
	interface Window {
		/** Forms submitted before the page was ready; `undefined` as soon as it is ready. */
		earlySubmits?: import('#lib/ui/early-submit.js').EarlySubmit[];
		/** What was chosen before the page was ready (src/app.html). */
		earlyChoices?: import('#lib/ui/early-submit.js').EarlyChoice[];
	}
}

export {};
