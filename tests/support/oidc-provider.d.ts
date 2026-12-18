// `oidc-provider` liefert keine Typen. Hier steht nur, was der Testdienst in oidc.ts braucht.
declare module 'oidc-provider' {
	import type { IncomingMessage, ServerResponse } from 'node:http';

	export default class Provider {
		constructor(issuer: string, configuration?: Record<string, unknown>);
		callback(): (request: IncomingMessage, response: ServerResponse) => void;
		interactionDetails(
			request: IncomingMessage,
			response: ServerResponse
		): Promise<{ uid: string; prompt: { name: string } }>;
		interactionFinished(
			request: IncomingMessage,
			response: ServerResponse,
			result: Record<string, unknown>,
			options?: { mergeWithLastSubmission?: boolean }
		): Promise<void>;
	}
}
