<!--
	Field for several entries from a list that can grow: typing suggests what is there, and what is missing can
	be added right away. Chosen entries stand above the field as chips; a tap removes one. In a form every
	entry goes along under `name`, and so does text still in the field.

	Keyboard: arrow keys move through the suggestions, Enter or a comma takes one, Escape closes the list,
	Backspace in the empty field removes the last entry. Enter never submits the form. Leaving the field takes in what was
	typed; only with Tab, after moving to a suggestion with the arrow keys, that suggestion.

	Before the page is ready, the script in src/app.html collects confirmed names in `data-early-names`, which shows
	them above the field; `releaseEarlySubmits` then hands them over like a typed list.
-->
<script module lang="ts">
	/** A way to take in an entry that is not among the options. */
	export interface Creation {
		label: (entry: string) => string;
		/** After the entry was added. */
		chosen?: (entry: string) => void;
	}
</script>

<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import { scale } from 'svelte/transition';
	import { tick } from 'svelte';
	import Field from './Field.svelte';
	import { adopt, suggest } from './suggestions.js';
	import { useUiTexts } from './texts.js';

	interface Props {
		label: string;
		name: string;
		/** What is there to choose from. */
		options: string[];
		/** The chosen entries, in the order in which they were added. */
		value: string[];
		/** Text in the field that is not an entry yet. */
		text?: string;
		hint?: string;
		error?: string;
		/** As at `Field`: the fields the error can belong to. */
		field?: string[];
		maxlength?: number;
		/** What is offered for a new entry; Enter takes the first one. */
		creations?: Creation[];
		/** A word about a chosen entry, shown in its chip. */
		note?: (entry: string) => string | undefined;
		/** What to announce when an entry was added; otherwise only that it was. */
		added?: (entry: string) => string | undefined;
		/** Field and value under which a chosen entry goes along, if not `name` and the entry itself. */
		sentAs?: (entry: string) => { name: string; value: string | number };
		/** The list stays open after a tap on a suggestion, to choose several in a row. */
		several?: boolean;
	}

	const t = useUiTexts();

	let {
		label,
		name,
		options,
		value = $bindable(),
		text = $bindable(''),
		hint,
		error,
		field,
		maxlength,
		creations = [{ label: t.create }],
		note,
		added: said,
		sentAs = (entry) => ({ name, value: entry }),
		several = false
	}: Props = $props();

	const id = $props.id();
	let open = $state(false);
	/** Position of the highlighted suggestion; -1: none. */
	let active = $state(-1);
	/** The arrow keys led to the highlighted suggestion; otherwise it is only the best match for the text. */
	let moved = false;
	let announcement = $state('');
	let root: HTMLElement;
	let input: HTMLInputElement;

	const found = $derived(suggest(options, value, text));
	const entries = $derived.by((): { id: string | number; entry: string; label: string; chosen?: Creation['chosen'] }[] => {
		const { matches, create } = found;
		return [
			...matches.map((entry) => ({ id: entry, entry, label: entry })),
			...(create === null
				? []
				: creations.map(({ label, chosen }, n) => ({ id: n, entry: create, label: label(create), chosen })))
		];
	});
	const expanded = $derived(open && entries.length > 0);

	async function show() {
		open = true;
		await tick();
		root.querySelector('[role=listbox]')?.scrollIntoView({ block: 'nearest' });
	}
	function close() {
		open = false;
		active = -1;
		moved = false;
	}
	function add(...added: string[]) {
		const next = adopt(options, value, added);
		const fresh = next.slice(value.length);
		value = next;
		text = '';
		active = -1;
		moved = false;
		void announce(fresh);
	}
	async function announce(fresh: string[]) {
		// Only then is it known what became of them, see `Creation.chosen`.
		await tick();
		if (fresh.length === 0) announcement = t.alreadyChosen;
		else if (fresh.some((entry) => said?.(entry))) announcement = fresh.map((entry) => said?.(entry) ?? t.added([entry])).join(' ');
		else announcement = t.added(fresh);
	}
	function take(suggestion: (typeof entries)[number]) {
		add(suggestion.entry);
		suggestion.chosen?.(suggestion.entry);
	}
	async function remove(entry: string, position: number) {
		value = value.filter((other) => other !== entry);
		announcement = t.removed(entry);
		await tick();
		// Stay among the chips: focusing the field would open the keyboard of a phone.
		const chips = root.querySelectorAll<HTMLElement>('.chip');
		(chips[Math.min(position, chips.length - 1)] ?? input).focus();
	}
	async function move(step: number) {
		const last = entries.length - 1;
		if (!expanded) {
			await show();
			active = step > 0 ? 0 : last;
		} else active = active + step > last ? 0 : active + step < 0 ? last : active + step;
		moved = true;
		await tick();
		root.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
	}

	/** A mouse button or finger is down. */
	let pressing = false;
	/**
	 * The new chip moves everything below it. Whoever left the field by pressing a button would then let go beside it,
	 * so the text is only taken in once the press is over. A form sent with it takes the text along by itself.
	 */
	function left() {
		close();
		if (!text.trim()) return;
		const settle = () =>
			setTimeout(() => {
				if (input?.isConnected && document.activeElement !== input && text.trim()) add(text);
			});
		if (pressing) window.addEventListener('pointerup', settle, { once: true });
		else settle();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		// Already now: what the new entry adds to the form, such as the question for the winner, comes before the next stop.
		if (event.key === 'Tab') {
			const suggestion = expanded && moved ? entries[active] : undefined;
			if (suggestion) take(suggestion);
			else if (text.trim()) add(text);
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			void move(event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Enter') {
			// Also in the empty field: whoever confirms a name twice does not want to submit the form.
			event.preventDefault();
			// Only what can be seen: with the list closed, the text itself counts.
			const suggestion = expanded ? entries[active] : undefined;
			if (suggestion) take(suggestion);
			else if (text.trim()) add(text);
		} else if (event.key === 'Escape' && expanded) {
			// Only the list, not a dialog around the field.
			event.preventDefault();
			event.stopPropagation();
			close();
		} else if (event.key === 'Backspace' && text === '' && value.length > 0) {
			const entry = value[value.length - 1];
			value = value.slice(0, -1);
			announcement = t.removed(entry);
		}
	}
	function oninput(event: Event & { currentTarget: HTMLInputElement }) {
		text = event.currentTarget.value;
		// Also the way for phone keyboards, which often report no key, and for pasted lists.
		if (text.includes(',')) {
			const parts = text.split(',');
			const rest = parts.pop() ?? '';
			if (parts.some((part) => part.trim())) add(...parts);
			text = rest.trimStart();
			// Also if the state was the same before: the comma must not stay in the field.
			event.currentTarget.value = text;
		}
		// Early names can arrive when the focus is already elsewhere; then nothing would close the list.
		if (document.activeElement !== event.currentTarget) return;
		// The best match is highlighted, so that Enter takes it.
		active = text.trim() ? 0 : -1;
		moved = false;
		void show();
	}
</script>

<svelte:window
	onpointerdowncapture={() => (pressing = true)}
	onpointerupcapture={() => (pressing = false)}
	onpointercancelcapture={() => (pressing = false)}
	onpointerdown={({ target }) => {
		// A tap beside the field does not take the focus away on every phone.
		if (open && !(target instanceof Node && root.contains(target))) close();
	}}
/>

<div class="tokens" bind:this={root}>
	<Field {label} {hint} {error} {field}>
		{#snippet children(control)}
			{#if value.length}
				<ul aria-label={label}>
					{#each value as entry, position (entry)}
						{@const word = note?.(entry)}
						{@const sent = sentAs(entry)}
						<li in:scale={{ start: 0.8, duration: prefersReducedMotion.current ? 0 : 180 }}>
							<button type="button" class="chip" aria-label={t.remove({ entry, note: word })} onclick={() => remove(entry, position)}>
								<span>{entry}{#if word}{' '}<small>{word}</small>{/if}</span>
								<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
									<path d="M6 6l12 12M18 6L6 18" />
								</svg>
							</button>
							<input type="hidden" name={sent.name} value={sent.value} />
						</li>
					{/each}
				</ul>
			{/if}
			<div class="box" data-early-names="">
				<input
					{name}
					{maxlength}
					role="combobox"
					autocomplete="off"
					autocapitalize="sentences"
					enterkeyhint="done"
					aria-autocomplete="list"
					aria-expanded={expanded}
					aria-controls="{id}-list"
					aria-activedescendant={expanded && active >= 0 ? `${id}-${active}` : undefined}
					bind:this={input}
					bind:value={text}
					{onkeydown}
					{oninput}
					onclick={show}
					onblur={left}
					{...control}
				/>
				<!-- The focus stays in the field; the keyboard works there. -->
				<ul
					class="list"
					role="listbox"
					id="{id}-list"
					aria-label={t.suggestions(label)}
					hidden={!expanded}
					onpointerdown={(event) => event.preventDefault()}
				>
					{#if expanded}
						{#each entries as suggestion, position (suggestion.id)}
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<li
								role="option"
								id="{id}-{position}"
								aria-selected={position === active}
								onclick={() => {
									take(suggestion);
									if (!several) close();
								}}
							>
								{suggestion.label}
							</li>
						{/each}
					{/if}
				</ul>
			</div>
		{/snippet}
	</Field>
	<p class="visually-hidden" aria-live="polite">{announcement}</p>
</div>

<style>
	.tokens {
		min-width: 0;
	}
	ul {
		padding: 0;
		list-style: none;
	}
	ul:not(.list) {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		min-width: 0;
	}
	ul:not(.list) li {
		min-width: 0;
		max-width: 100%;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--s2);
		max-width: 100%;
		min-height: var(--tap);
		padding: var(--s1) var(--s3) var(--s1) var(--s4);
		border: 1.5px solid var(--action);
		border-radius: var(--r-control);
		background: var(--action);
		color: var(--on-action);
		font-weight: 600;
		text-align: left;
	}
	.chip span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.chip small {
		font-size: var(--text-small);
		font-weight: 400;
	}
	svg {
		flex: none;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.5;
		stroke-linecap: round;
	}
	.box {
		position: relative;
	}
	.box:not([data-early-names=''])::before {
		display: block;
		margin-bottom: var(--s2);
		font-weight: 600;
		overflow-wrap: anywhere;
		content: attr(data-early-names);
	}
	.list {
		position: absolute;
		z-index: 2;
		inset: calc(100% + var(--s1)) 0 auto;
		max-height: calc(5.5 * var(--tap));
		padding: var(--s1);
		overflow-y: auto;
		scrollbar-width: thin;
		overscroll-behavior: contain;
		/* Scrolled into view, it stays clear of the navigation at the bottom. */
		scroll-margin-bottom: calc(var(--nav-height) + var(--s4));
		border: 1.5px solid var(--line-control);
		border-radius: var(--r-image);
		background: var(--bg);
	}
	.list li {
		display: flex;
		align-items: center;
		min-height: var(--tap);
		padding: var(--s1) var(--s3);
		border-radius: var(--r-image);
		overflow-wrap: anywhere;
		cursor: pointer;
	}
	.list li[aria-selected='true'] {
		background: var(--action);
		color: var(--on-action);
	}
	@media (hover: hover) {
		.list li:hover:not([aria-selected='true']) {
			background: var(--surface);
		}
	}
	@media (forced-colors: active) {
		.list li[aria-selected='true'] {
			forced-color-adjust: none;
			background: Highlight;
			color: HighlightText;
		}
	}
</style>
