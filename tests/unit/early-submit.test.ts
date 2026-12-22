import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { releaseEarlySubmits, type EarlyChoice, type EarlySubmit } from '#lib/ui/early-submit.js';

/** What the page is doing, in the order in which it happens. */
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
			log.push(`submit ${name}`);
			if (options.fails) throw new TypeError(`Note by ${name}`);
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
		click: vi.fn(() => log.push(`click ${name}`)),
		...fields
	};
}

const settled = async () => {
	log.push('Svelte settles');
};

test('a form submitted early is sent, with the same button and without the busy state', async () => {
	const first = early('a');
	const second = early('b');
	const target = { earlySubmits: [first.entry, second.entry] as EarlySubmit[] | undefined };
	// The submitted form must already be let through, otherwise the script would hold it back again.
	first.form.requestSubmit.mockImplementation(() => expect(target.earlySubmits).toBeUndefined());

	await releaseEarlySubmits(target, settled);

	expect(first.form.requestSubmit).toHaveBeenCalledExactlyOnceWith(first.submitter);
	expect(second.form.requestSubmit).toHaveBeenCalledExactlyOnceWith(second.submitter);
	expect([first.submitter.disabled, second.submitter.disabled]).toEqual([false, false]);
	expect(first.form.attributes.has('aria-busy')).toBe(false);
});

test('a form that is no longer on the page is not submitted', async () => {
	const gone = early('a', { connected: false });
	await releaseEarlySubmits({ earlySubmits: [gone.entry] }, settled);
	expect(gone.form.requestSubmit).not.toHaveBeenCalled();
});

test('without forms submitted early the page is only reported as ready', async () => {
	const target: { earlySubmits?: EarlySubmit[] } = { earlySubmits: [] };
	await releaseEarlySubmits(target, settled);
	expect(target.earlySubmits).toBeUndefined();
	await releaseEarlySubmits(target, settled);
	expect(target.earlySubmits).toBeUndefined();
});

test('a form without a button (Enter in the field) is sent too', async () => {
	const { form } = early('a');
	await releaseEarlySubmits({ earlySubmits: [{ form: form as unknown as HTMLFormElement, submitter: null }] }, settled);
	expect(form.requestSubmit).toHaveBeenCalledExactlyOnceWith(null);
});

test('an error in one form does not lose the others and only its name is logged', async () => {
	const broken = early('broken', { fails: true });
	const fine = early('fine');
	await releaseEarlySubmits({ earlySubmits: [broken.entry, fine.entry] }, settled);

	expect(log).toEqual(['Svelte settles', 'submit broken', 'submit fine']);
	expect([broken.submitter.disabled, fine.submitter.disabled]).toEqual([false, false]);
	expect(console.error).toHaveBeenCalledTimes(1);
	const line = String(vi.mocked(console.error).mock.calls[0][0]);
	expect(line).toContain('TypeError');
	expect(line).not.toContain('Note');
});

test('early choices come back before anything is submitted: select, checkbox, button', async () => {
	const select = element('location', { multiple: false, value: 'start', options: [] });
	const box = element('checkbox', { checked: false });
	const radio = element('colour', { checked: false });
	const toggle = element('Anna', {});
	const form = early('form');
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
	// A button pressed three times ends up in a different state than before: click once.
	expect(toggle.click).toHaveBeenCalledTimes(1);
	expect(log).toEqual([
		'input location',
		'change location',
		'input checkbox',
		'change checkbox',
		'input colour',
		'change colour',
		'click Anna',
		'Svelte settles',
		'submit form'
	]);
});

test('names confirmed early are handed to their field as a list, with the text still being typed at the end', async () => {
	const box = { setAttribute: vi.fn() };
	const tags = element('tags', { value: 'Fou', closest: () => box });
	const form = early('form');
	const choice = { kind: 'names', element: tags, names: ['Solo', 'Second one'] } as unknown as EarlyChoice;
	// The field gets the list with the event, before the form is sent.
	tags.dispatchEvent.mockImplementation((event) => {
		log.push(`${event.type} ${tags.value}`);
		return true;
	});
	await releaseEarlySubmits({ earlySubmits: [form.entry], earlyChoices: [choice] }, settled);
	expect(log).toEqual(['input Solo,Second one,Fou', 'Svelte settles', 'submit form']);
	// What the script in app.html showed above the field is gone: the field shows the names itself now.
	expect(box.setAttribute).toHaveBeenCalledExactlyOnceWith('data-early-names', '');
});

test('a text typed early comes back if the page has put its own there, but not over a restored draft', async () => {
	const field = (name: string, value: string) => element(name, { value });
	const kept = field('kept', 'Win');
	const emptied = field('emptied', 'Win');
	const drafted = field('drafted', 'Win');
	const form = early('form');
	const choices = [kept, emptied, drafted].map((one) => ({ kind: 'text', element: one, value: 'Win', served: '' }) as unknown as EarlyChoice);
	let rounds = 0;
	await releaseEarlySubmits({ earlySubmits: [form.entry], earlyChoices: choices }, async () => {
		log.push('Svelte settles');
		if (rounds++) return;
		emptied.value = '';
		drafted.value = 'Wingspan: Europe';
	});
	expect([kept.value, emptied.value, drafted.value]).toEqual(['Win', 'Win', 'Wingspan: Europe']);
	expect(log).toEqual(['Svelte settles', 'input kept', 'input emptied', 'Svelte settles', 'submit form']);
});

test('any other button is pressed once, after the choices made before it', async () => {
	const box = element('checkbox', { checked: false });
	const ask = element('ask', {});
	const choices = [{ kind: 'check', element: box, checked: true }, { kind: 'press', element: ask }] as unknown as EarlyChoice[];
	await releaseEarlySubmits({ earlySubmits: [], earlyChoices: choices }, settled);
	expect(log).toEqual(['input checkbox', 'change checkbox', 'click ask', 'Svelte settles']);
});

test('a button pressed an even number of times stays as it was', async () => {
	const toggle = element('Anna', {});
	await releaseEarlySubmits({ earlySubmits: [], earlyChoices: [{ kind: 'toggle', element: toggle, clicks: 2 } as unknown as EarlyChoice] }, settled);
	expect(toggle.click).not.toHaveBeenCalled();
});

test('a multiple select gets back exactly the early options', async () => {
	const options = [{ value: 'a', selected: true }, { value: 'b', selected: false }, { value: 'c', selected: true }];
	const select = element('list', { multiple: true, options });
	await releaseEarlySubmits(
		{ earlySubmits: [], earlyChoices: [{ kind: 'select', element: select, values: ['b', 'c'] } as unknown as EarlyChoice] },
		settled
	);
	expect(options.map((option) => option.selected)).toEqual([false, true, true]);
});

test('a choice that is no longer on the page is skipped, an error in one does not stop the others', async () => {
	const gone = element('gone', { checked: false }, false);
	const broken = element('broken', { checked: false });
	broken.dispatchEvent.mockImplementation(() => {
		throw new RangeError('Name Anna');
	});
	const fine = element('fine', { checked: false });
	await releaseEarlySubmits(
		{
			earlySubmits: [],
			earlyChoices: [gone, broken, fine].map((one) => ({ kind: 'check', element: one, checked: true }) as unknown as EarlyChoice)
		},
		settled
	);
	expect(gone.checked).toBe(false);
	expect(fine.checked).toBe(true);
	expect(log).toContain('change fine');
	expect(String(vi.mocked(console.error).mock.calls[0][0])).toContain('RangeError');
	expect(String(vi.mocked(console.error).mock.calls[0][0])).not.toContain('Anna');
});

test('if the page throws while taking in the choices, the forms are still sent and no longer locked', async () => {
	const first = early('a');
	const second = early('b');
	const select = element('location', { multiple: false, value: 'start', options: [] });
	const target = {
		earlySubmits: [first.entry, second.entry] as EarlySubmit[] | undefined,
		earlyChoices: [{ kind: 'select', element: select, values: ['7'] }] as unknown as EarlyChoice[] | undefined
	};
	const broken = async () => {
		log.push('Svelte settles');
		throw new RangeError('handler threw');
	};

	await expect(releaseEarlySubmits(target, broken)).rejects.toThrow('handler threw');

	// The forms are free, submitted and no longer “busy”, even though the error is passed on.
	expect(log).toEqual(['input location', 'change location', 'Svelte settles', 'submit a', 'submit b']);
	expect([first.submitter.disabled, second.submitter.disabled]).toEqual([false, false]);
	expect(first.form.attributes.has('aria-busy')).toBe(false);
	expect(target.earlySubmits).toBeUndefined();
	expect(target.earlyChoices).toBeUndefined();

	// The same if it already throws before a typed text comes back.
	log = [];
	const third = early('c');
	const text = element('text', { value: '' });
	const typed = [{ kind: 'text', element: text, value: 'Win', served: '' }] as unknown as EarlyChoice[];
	await expect(releaseEarlySubmits({ earlySubmits: [third.entry], earlyChoices: typed }, broken)).rejects.toThrow('handler threw');
	expect(log).toEqual(['Svelte settles', 'input text', 'submit c']);
	expect(text.value).toBe('Win');
});
