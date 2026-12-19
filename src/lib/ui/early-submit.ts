// Läuft im Browser. Gegenstück zum Skript in src/app.html, das Formulare festhält, die abgeschickt
// werden, bevor die Seite bereit ist.

export interface EarlySubmit {
	form: HTMLFormElement;
	submitter: HTMLButtonElement | HTMLInputElement | null;
}

/**
 * Die Seite ist bereit: Ab jetzt greift `use:enhance`, und das Skript in app.html lässt Formulare
 * durch. Was bis dahin abgeschickt wurde, geht jetzt ab, mit derselben Schaltfläche und den
 * Eingaben von damals, denn die Seite wurde nicht neu geladen.
 */
export function releaseEarlySubmits(target: { earlySubmits?: EarlySubmit[] }): void {
	const queue = target.earlySubmits ?? [];
	target.earlySubmits = undefined;
	for (const { form, submitter } of queue) {
		form.removeAttribute('aria-busy');
		if (submitter) submitter.disabled = false;
		if (form.isConnected) form.requestSubmit(submitter);
	}
}
