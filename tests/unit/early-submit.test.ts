import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { releaseEarlySubmits, type EarlyChoice, type EarlySubmit } from '#lib/ui/early-submit.js';

/** Was die Seite gerade tut, in der Reihenfolge, in der es geschieht. */
let log: string[];
beforeEach(() => {
	log = [];
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

function early(name: string, options: { connected?: boolean; fails?: boolean } = {}) {
	const submitter = { disabled: true } as HTMLButtonElement;
	const form = {
		isConnected: options.connected ?? true,
		attributes: new Set(['aria-busy']),
		removeAttribute(attribute: string) {
			this.attributes.delete(attribute);
		},
		requestSubmit: vi.fn((given: unknown) => {
			log.push(`abschicken ${name}`);
			if (options.fails) throw new TypeError(`Notiz von ${name}`);
			return given;
		})
	};
	return { form, submitter, entry: { form, submitter } as unknown as EarlySubmit };
}

function element<T extends object>(name: string, fields: T, connected = true) {
	return {
		isConnected: connected,
		dispatchEvent: vi.fn((event: Event) => {
			log.push(`${event.type} ${name}`);
			return true;
		}),
		click: vi.fn(() => log.push(`klick ${name}`)),
		...fields
	};
}

const settled = async () => {
	log.push('Svelte rechnet');
};

test('ein früh abgeschicktes Formular geht ab, mit derselben Schaltfläche und ohne Wartezustand', async () => {
	const first = early('a');
	const second = early('b');
	const target = { earlySubmits: [first.entry, second.entry] as EarlySubmit[] | undefined };
	// Das abgeschickte Formular muss schon durchgelassen werden, sonst hielte das Skript es wieder fest.
	first.form.requestSubmit.mockImplementation(() => expect(target.earlySubmits).toBeUndefined());

	await releaseEarlySubmits(target, settled);

	expect(first.form.requestSubmit).toHaveBeenCalledExactlyOnceWith(first.submitter);
	expect(second.form.requestSubmit).toHaveBeenCalledExactlyOnceWith(second.submitter);
	expect([first.submitter.disabled, second.submitter.disabled]).toEqual([false, false]);
	expect(first.form.attributes.has('aria-busy')).toBe(false);
});

test('ein Formular, das nicht mehr auf der Seite steht, wird nicht abgeschickt', async () => {
	const gone = early('a', { connected: false });
	await releaseEarlySubmits({ earlySubmits: [gone.entry] }, settled);
	expect(gone.form.requestSubmit).not.toHaveBeenCalled();
});

test('ohne früh abgeschickte Formulare wird die Seite nur als bereit gemeldet', async () => {
	const target: { earlySubmits?: EarlySubmit[] } = { earlySubmits: [] };
	await releaseEarlySubmits(target, settled);
	expect(target.earlySubmits).toBeUndefined();
	await releaseEarlySubmits(target, settled);
	expect(target.earlySubmits).toBeUndefined();
});

test('ein Formular ohne Schaltfläche (Enter im Feld) geht ebenfalls ab', async () => {
	const { form } = early('a');
	await releaseEarlySubmits({ earlySubmits: [{ form: form as unknown as HTMLFormElement, submitter: null }] }, settled);
	expect(form.requestSubmit).toHaveBeenCalledExactlyOnceWith(null);
});

test('ein Fehler bei einem Formular lässt die übrigen nicht verloren gehen und nennt nur den Namen', async () => {
	const broken = early('kaputt', { fails: true });
	const fine = early('heil');
	await releaseEarlySubmits({ earlySubmits: [broken.entry, fine.entry] }, settled);

	expect(log).toEqual(['Svelte rechnet', 'abschicken kaputt', 'abschicken heil']);
	expect([broken.submitter.disabled, fine.submitter.disabled]).toEqual([false, false]);
	expect(console.error).toHaveBeenCalledTimes(1);
	const line = String(vi.mocked(console.error).mock.calls[0][0]);
	expect(line).toContain('TypeError');
	expect(line).not.toContain('Notiz');
});

test('frühe Auswahlen kommen zurück, bevor abgeschickt wird: Auswahl, Kästchen, Knopf', async () => {
	const select = element('Standort', { multiple: false, value: 'Anfang', options: [] });
	const box = element('Kästchen', { checked: false });
	const radio = element('Farbe', { checked: false });
	const toggle = element('Anna', {});
	const form = early('Formular');
	const choices = [
		{ kind: 'select', element: select, values: ['7'] },
		{ kind: 'check', element: box, checked: true },
		{ kind: 'check', element: radio, checked: true },
		{ kind: 'toggle', element: toggle, clicks: 3 }
	] as unknown as EarlyChoice[];

	await releaseEarlySubmits({ earlySubmits: [form.entry], earlyChoices: choices }, settled);

	expect(select.value).toBe('7');
	expect(box.checked).toBe(true);
	expect(radio.checked).toBe(true);
	// Ein Knopf, der dreimal gedrückt wurde, steht danach anders als vorher: einmal klicken.
	expect(toggle.click).toHaveBeenCalledTimes(1);
	expect(log).toEqual([
		'input Standort',
		'change Standort',
		'input Kästchen',
		'change Kästchen',
		'input Farbe',
		'change Farbe',
		'klick Anna',
		'Svelte rechnet',
		'abschicken Formular'
	]);
});

test('ein Knopf, der gerade oft gedrückt wurde, bleibt wie er war', async () => {
	const toggle = element('Anna', {});
	await releaseEarlySubmits({ earlySubmits: [], earlyChoices: [{ kind: 'toggle', element: toggle, clicks: 2 } as unknown as EarlyChoice] }, settled);
	expect(toggle.click).not.toHaveBeenCalled();
});

test('eine Mehrfachauswahl bekommt genau die frühen Optionen zurück', async () => {
	const options = [{ value: 'a', selected: true }, { value: 'b', selected: false }, { value: 'c', selected: true }];
	const select = element('Liste', { multiple: true, options });
	await releaseEarlySubmits(
		{ earlySubmits: [], earlyChoices: [{ kind: 'select', element: select, values: ['b', 'c'] } as unknown as EarlyChoice] },
		settled
	);
	expect(options.map((option) => option.selected)).toEqual([false, true, true]);
});

test('eine Auswahl, die nicht mehr auf der Seite steht, wird übersprungen, ein Fehler bei ihr stoppt die anderen nicht', async () => {
	const gone = element('weg', { checked: false }, false);
	const broken = element('kaputt', { checked: false });
	broken.dispatchEvent.mockImplementation(() => {
		throw new RangeError('Name Anna');
	});
	const fine = element('heil', { checked: false });
	await releaseEarlySubmits(
		{
			earlySubmits: [],
			earlyChoices: [gone, broken, fine].map((one) => ({ kind: 'check', element: one, checked: true }) as unknown as EarlyChoice)
		},
		settled
	);
	expect(gone.checked).toBe(false);
	expect(fine.checked).toBe(true);
	expect(log).toContain('change heil');
	expect(String(vi.mocked(console.error).mock.calls[0][0])).toContain('RangeError');
	expect(String(vi.mocked(console.error).mock.calls[0][0])).not.toContain('Anna');
});

test('wirft die Seite beim Einrechnen der Auswahlen einen Fehler, gehen die Formulare trotzdem ab und sind nicht mehr gesperrt', async () => {
	const first = early('a');
	const second = early('b');
	const select = element('Standort', { multiple: false, value: 'Anfang', options: [] });
	const target = {
		earlySubmits: [first.entry, second.entry] as EarlySubmit[] | undefined,
		earlyChoices: [{ kind: 'select', element: select, values: ['7'] }] as unknown as EarlyChoice[] | undefined
	};
	const broken = async () => {
		log.push('Svelte rechnet');
		throw new RangeError('Handler warf');
	};

	await expect(releaseEarlySubmits(target, broken)).rejects.toThrow('Handler warf');

	// Die Formulare sind frei, abgeschickt und nicht mehr „beschäftigt“, auch wenn der Fehler weitergereicht wird.
	expect(log).toEqual(['input Standort', 'change Standort', 'Svelte rechnet', 'abschicken a', 'abschicken b']);
	expect([first.submitter.disabled, second.submitter.disabled]).toEqual([false, false]);
	expect(first.form.attributes.has('aria-busy')).toBe(false);
	expect(target.earlySubmits).toBeUndefined();
	expect(target.earlyChoices).toBeUndefined();
});
