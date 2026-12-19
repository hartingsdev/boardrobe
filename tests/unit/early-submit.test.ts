import { expect, test, vi } from 'vitest';
import { releaseEarlySubmits, type EarlySubmit } from '#lib/ui/early-submit.js';

function early(connected = true) {
	const submitter = { disabled: true } as HTMLButtonElement;
	const form = {
		isConnected: connected,
		attributes: new Set(['aria-busy']),
		removeAttribute(name: string) {
			this.attributes.delete(name);
		},
		requestSubmit: vi.fn()
	};
	return { form, submitter, entry: { form, submitter } as unknown as EarlySubmit };
}

test('ein früh abgeschicktes Formular geht ab, mit derselben Schaltfläche und ohne Wartezustand', () => {
	const first = early();
	const second = early();
	const target = { earlySubmits: [first.entry, second.entry] as EarlySubmit[] | undefined };
	// Das abgeschickte Formular muss schon durchgelassen werden, sonst hielte das Skript es wieder fest.
	first.form.requestSubmit.mockImplementation(() => expect(target.earlySubmits).toBeUndefined());

	releaseEarlySubmits(target);

	expect(first.form.requestSubmit).toHaveBeenCalledExactlyOnceWith(first.submitter);
	expect(second.form.requestSubmit).toHaveBeenCalledExactlyOnceWith(second.submitter);
	expect([first.submitter.disabled, second.submitter.disabled]).toEqual([false, false]);
	expect(first.form.attributes.has('aria-busy')).toBe(false);
});

test('ein Formular, das nicht mehr auf der Seite steht, wird nicht abgeschickt', () => {
	const gone = early(false);
	releaseEarlySubmits({ earlySubmits: [gone.entry] });
	expect(gone.form.requestSubmit).not.toHaveBeenCalled();
});

test('ohne früh abgeschickte Formulare wird die Seite nur als bereit gemeldet', () => {
	const target: { earlySubmits?: EarlySubmit[] } = { earlySubmits: [] };
	releaseEarlySubmits(target);
	expect(target.earlySubmits).toBeUndefined();
	releaseEarlySubmits(target);
	expect(target.earlySubmits).toBeUndefined();
});

test('ein Formular ohne Schaltfläche (Enter im Feld) geht ebenfalls ab', () => {
	const { form } = early();
	releaseEarlySubmits({ earlySubmits: [{ form: form as unknown as HTMLFormElement, submitter: null }] });
	expect(form.requestSubmit).toHaveBeenCalledExactlyOnceWith(null);
});
