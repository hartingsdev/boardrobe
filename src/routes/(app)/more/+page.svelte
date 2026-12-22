<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { clearDrafts, dropDraft, readDraft, tabStorage, writeDraft } from '#lib/games/drafts.js';
	import { PALETTES } from '#lib/games/poster.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { useTexts } from '#lib/texts/context.js';
	import { LANGUAGE_NAMES } from '#lib/texts/language.js';
	import Button from '#lib/ui/Button.svelte';
	import Dot from '#lib/ui/Dot.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import type { PageProps } from './$types';
	import { appName, SHARE_ICON } from '../../nav.js';

	const t = useTexts();

	let { data, form }: PageProps = $props();

	const id = $props.id();

	const languages = [
		...Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value, label })),
		{ value: '', label: t.more.language.browser }
	];
	let language = $state(untrack(() => data.chosen));

	const sender = new Sender(t);
	let choice = $state<HTMLElement>();
	/** Chosen by a tap, which needs no button to save, unless it did not work. */
	let tapped = $state(false);
	const offersSaving = $derived(language !== data.chosen && (!tapped || sender.problem !== null));

	/** Without JavaScript the message comes with the page. */
	const message = $derived(sender.problem?.message ?? form?.message);

	/** The language being saved. */
	let sent: FormDataEntryValue | null = null;
	const save: SubmitFunction = (input) => {
		if (!sender.busy) sent = input.formData.get('language');
		return sender.send(reload)(input);
	};
	const here = () => ({ account: data.account, url: '/more' });
	/** The texts of a page are loaded once, so another language needs the page anew. The browser keeps the scroll position. */
	function reload() {
		// Somebody tapped another one meanwhile: the last tap counts. The sender takes it once this one is finished.
		if (tapped && language !== sent) {
			setTimeout(() => choice?.querySelector('form')?.requestSubmit());
			return;
		}
		// Kept like a draft: where the choice is on the screen.
		if (choice) writeDraft(tabStorage(), 'language', here(), choice.getBoundingClientRect().top);
		location.reload();
	}
	// Whoever made the choice goes on from there, also with keyboard and screen reader. The texts above can have another
	// height in the new language; the choice stays where it was all the same.
	onMount(() => {
		const top = readDraft<number>(tabStorage(), 'language', here());
		if (top === null || !choice) return;
		dropDraft(tabStorage(), 'language');
		choice.querySelector<HTMLElement>(':checked')?.focus({ preventScroll: true });
		scrollBy({ top: choice.getBoundingClientRect().top - top, behavior: 'instant' });
	});

	/**
	 * A tap applies the language at once. The arrow keys pass through the options, and loading the page at every step
	 * would throw people out of the group: for them the button below appears. Their clicks have no `detail`.
	 */
	function chooseByTap(event: MouseEvent & { currentTarget: HTMLFormElement }) {
		const { target, currentTarget, detail } = event;
		if (!(target instanceof HTMLInputElement)) return;
		tapped = detail > 0;
		// After a problem nobody knows which one is saved, so even the one of the page is sent.
		if (tapped && (target.value !== data.chosen || sender.problem)) currentTarget.requestSubmit();
	}

	interface Entry {
		href: string;
		label: string;
		text: string;
		/** Path of a line icon on 24 x 24. */
		icon: string;
		/** Number of the poster palette whose sky colour is behind the icon. */
		palette: number;
		/** Something there has not been seen yet. */
		news?: boolean;
		/**
		 * Loads the page as a whole and nothing in advance. For “What’s new”: loading counts as seeing, and a tab from
		 * before an update gets the new version of the app this way.
		 */
		whole?: boolean;
	}
	const groups = $derived<{ key: string; title: string; entries: Entry[] }[]>([
		{
			key: 'shelf',
			title: t.more.shelf,
			entries: [
				{
					href: '/more/locations',
					label: t.more.locations,
					text: t.more.locationsText({ names: data.locations, games: data.shelved }),
					icon: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM10 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0z',
					palette: 1
				},
				{
					href: '/more/categories',
					label: t.more.categories,
					text: t.more.labelsText(data.categories),
					icon: 'M4 5.5a1.5 1.5 0 0 1 1.5-1.5H12l8 8-8 8-8-8zM8 8h.01',
					palette: 2
				},
				{
					href: '/more/tags',
					label: t.more.tags,
					text: t.more.labelsText(data.tags),
					icon: 'M9 4L7 20M17 4l-2 16M4 9h16M3.5 15h16',
					palette: 7
				},
				{
					href: '/more/archive',
					label: t.more.archive,
					text: t.more.archiveText(data.archived),
					icon: 'M3.5 5h17v4h-17zM5 9v11h14V9M10 13h4',
					palette: 8
				},
				{
					href: '/more/share',
					label: t.share.title,
					text: t.share.entry(data.links),
					icon: SHARE_ICON,
					palette: 3
				}
			]
		},
		{
			key: 'company',
			title: t.more.company,
			entries: [
				{
					href: '/more/players',
					label: t.more.players,
					text: t.more.playersText(data.players),
					icon: 'M5.5 7.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.2a3.5 3.5 0 0 1 0 6.6M18 14.2c2.5.8 3.5 3 3.5 5.800',
					palette: 6
				}
			]
		},
		{
			key: 'account',
			title: t.more.account,
			entries: [
				{
					href: '/more/access',
					label: t.more.access,
					text: t.more.accessText,
					icon: 'M4 5h16v11H10l-5 4v-4H4z',
					palette: 3
				},
				{
					href: '/more/export',
					label: t.more.export,
					text: t.more.exportText,
					icon: 'M12 4v11M7 11l5 5 5-5M5 20h14',
					palette: 5
				},
				{
					href: '/more/whats-new',
					label: t.whatsNew.title,
					text: t.more.whatsNewText,
					icon: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
					palette: 6,
					news: data.news,
					whole: true
				},
				{
					href: '/more/about',
					label: t.more.about,
					text: t.more.aboutText,
					icon: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0zM12 8h.01M11 12h1v5h1',
					palette: 4
				}
			]
		}
	]);
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.common.area, app: appName })}</title></svelte:head>

{#snippet drawing(path: string)}
	<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d={path} /></svg>
{/snippet}

<PageBar title={t.common.area} />
<div class="groups">
	{#each groups as { key, title, entries }, index (key)}
		<section aria-labelledby="{id}-{index}">
			<h2 id="{id}-{index}">{title}</h2>
			<ul>
				{#each entries as { href, label, text, icon, palette, news, whole } (href)}
					<li>
						<a class="gives wide" {href} data-sveltekit-reload={whole}>
							<span class="icon" style:background={PALETTES[palette - 1].sky} style:color={PALETTES[palette - 1].ink}>{@render drawing(icon)}</span>
							<span class="words">
								<b>{label}</b>
								<small>{text}</small>
							</span>
							{#if news}<span class="news"><Dot label={t.whatsNew.unread} /></span>{/if}
							{@render drawing('M9 6l6 6-6 6')}
						</a>
					</li>
				{/each}
				{#if index === groups.length - 1}
					<li class="language" id="language" bind:this={choice}>
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
						<form method="POST" action="?/language" onclick={chooseByTap} use:enhance={save}>
							<Segmented label={t.more.language.label} name="language" options={languages} bind:value={language} />
							{#if message}<p class="problem" role="alert">{message}</p>{/if}
							{#if offersSaving}
								<Button type="submit" variant="primary">{t.more.language.save}</Button>
							{/if}
							<noscript><Button type="submit" variant="primary">{t.more.language.save}</Button></noscript>
						</form>
					</li>
					<li>
						<form method="POST" action="/auth/logout" onsubmit={() => clearDrafts(tabStorage())}>
							<button class="gives wide">
								<span class="icon plain">{@render drawing('M14 4H5v16h9M10 12h11M17 8l4 4-4 4')}</span>
								<span class="words"><b>{t.more.signOut}</b></span>
							</button>
						</form>
					</li>
				{/if}
			</ul>
		</section>
	{/each}
	<p>{t.more.version({ app: appName, version: data.version })}</p>
</div>

<style>
	.groups {
		display: grid;
		gap: var(--s5);
		max-width: 35rem;
	}
	h2 {
		margin: 0 var(--s1) var(--s2);
		color: var(--muted);
		font-family: inherit;
		font-size: var(--text-small);
		font-weight: 650;
		letter-spacing: normal;
	}
	p {
		margin: 0 var(--s1);
		color: var(--muted);
		font-size: var(--text-small);
	}
	ul {
		padding: 0;
		overflow: hidden;
		border-radius: var(--r-sheet);
		background: var(--surface);
		list-style: none;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.language form {
		display: grid;
		gap: var(--s2);
		justify-items: start;
		padding: var(--s3);
	}
	.problem {
		margin: 0;
		color: var(--danger);
	}
	.wide {
		display: flex;
		align-items: center;
		gap: var(--s-row);
		width: 100%;
		min-height: 66px;
		padding: var(--s2) var(--s3);
		border: 0;
		border-radius: var(--r-sheet);
		background: none;
		text-align: left;
		text-decoration: none;
	}
	.wide:focus-visible {
		outline-offset: -4px;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 42px;
		height: 42px;
		border-radius: 11px;
	}
	.plain {
		border: 1px solid var(--line-control);
	}
	.words {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.news {
		color: var(--danger);
	}
	svg {
		flex: none;
	}
	path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	b,
	small {
		display: block;
	}
	b {
		font-size: var(--text-strong);
	}
	small {
		color: var(--muted);
		font-size: var(--text-small);
		line-height: 1.35;
	}
	@media (hover: hover) {
		.wide:hover b {
			text-decoration: underline;
		}
	}
</style>
