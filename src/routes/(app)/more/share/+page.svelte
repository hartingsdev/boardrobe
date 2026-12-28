<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import LeaveGuard from '#lib/games/LeaveGuard.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft } from '#lib/games/submit.js';
	import { lastDay } from '#lib/shared/key-life.js';
	import {
		DEFAULT_LINK_LIFETIME,
		LINK_LIFETIMES,
		LINK_NAME_MAX,
		LINK_NOTE_MAX,
		type LinkLifetime
	} from '#lib/shared/share-link.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import CopyButton from '#lib/ui/CopyButton.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Field from '#lib/ui/Field.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { showProblem, showToast } from '#lib/ui/Toast.svelte';
	import { SHARE_ICON } from '../../../nav.js';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	const EYE = 'M2.5 12C4.5 8 8 5.5 12 5.5s7.5 2.5 9.5 6.5c-2 4-5.5 6.5-9.5 6.5S4.5 16 2.5 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0z';
	const BIN = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5';

	const t = useTexts();

	let { data, form }: PageProps = $props();

	const blank = { note: '', shownName: '', lifetime: DEFAULT_LINK_LIFETIME as LinkLifetime };
	/** What the server says about a form that it rejected, without JavaScript: the page is a new one then. */
	const rejected = untrack(() => form);
	let values = $state({ ...blank, ...(rejected?.values && known(rejected.values)) });
	let restored = $state(false);
	const end = $derived(lastDay(values.lifetime, data.today));

	let list = $state<HTMLElement>();
	/** The link that is asking whether to delete it. */
	let asked = $state<number | null>(null);
	/** Whether the system has a way of sharing: phones do, many computers don’t. */
	let canSend = $state(false);
	onMount(() => void (canSend = typeof navigator.share === 'function'));

	const creating = new Sender(t);
	if (rejected?.message) creating.problem = { message: rejected.message, field: rejected.field ?? null, errors: rejected.errors };
	const deleting = new Sender(t);
	const draft = keepDraft(
		'link',
		() => $state.snapshot(values),
		(stored: typeof values) => {
			values = { ...blank, ...stored };
			restored = true;
		}
	);

	const differs = (from: typeof blank) =>
		values.note.trim() !== from.note.trim() || values.shownName.trim() !== from.shownName.trim() || values.lifetime !== from.lifetime;
	/** What was sent last. */
	let sent: typeof blank | null = null;

	/** The entries again; a time that is not offered becomes the suggested one. */
	function known({ note, shownName, lifetime }: Record<keyof typeof blank, string>): typeof blank {
		return { note, shownName, lifetime: LINK_LIFETIMES.find((value) => value === lifetime) ?? blank.lifetime };
	}

	async function send(url: string, shownName: string | null) {
		try {
			await navigator.share({ url, title: t.shared.heading(shownName) });
		} catch (problem) {
			// Closing the choice of apps is not a failure.
			if ((problem as Error).name !== 'AbortError') showProblem(t.share.sendFailed);
		}
	}

	/** Goes to a new link: on a phone the list is below the form, out of sight. */
	async function show(id: number) {
		await refreshAll();
		await tick();
		const title = document.getElementById(`link-${id}`);
		title?.focus({ preventScroll: true });
		title?.closest('li')?.scrollIntoView({ block: 'nearest' });
		showToast(t.share.created);
	}
</script>

{#snippet dot()}<span class="dot" aria-hidden="true">·</span>{/snippet}

<SubPage title={t.share.title} wide>
	<p class="intro">{t.share.intro}</p>
	<div class="columns">
		<form
			method="POST"
			action="?/create"
			{@attach creating.corrections}
			use:enhance={(input) => {
				restored = false;
				if (!creating.busy) sent = $state.snapshot(values);
				return creating.send(async (result) => {
					if (result.type !== 'success' || !result.data) return;
					// Whoever has left stays where they are.
					if (draft.left) return refreshAll();
					values = { ...blank };
					await show(result.data.id);
				}, draft)(input);
			}}
		>
			{#if restored}<p role="status">{t.common.entriesKept}</p>{/if}
			<Field label="{t.share.note} {t.common.optional}" hint={t.share.noteHint} error={creating.at('note')}>
				{#snippet children(control)}
					<input
						name="note"
						autocomplete="off"
						maxlength={LINK_NOTE_MAX}
						bind:value={values.note}
						{...control}
					/>
				{/snippet}
			</Field>
			<div class="life">
				<Segmented
					label={t.share.lifetime}
					name="lifetime"
					options={LINK_LIFETIMES.map((value) => ({ value, label: t.share.lifetimes[value] }))}
					bind:value={values.lifetime}
				/>
				<p class="hint" aria-live="polite">{end === null ? t.share.untilDeleted : t.share.untilDay(end)}</p>
				{#if creating.at('lifetime')}<p class="problem" role="alert">{creating.at('lifetime')}</p>{/if}
			</div>
			<Field label="{t.share.name} {t.common.optional}" hint={t.share.nameHint} error={creating.at('shownName')}>
				{#snippet children(control)}
					<input
						name="shownName"
						autocomplete="off"
						maxlength={LINK_NAME_MAX}
						bind:value={values.shownName}
						{...control}
					/>
				{/snippet}
			</Field>
			<Problem text={creating.problem?.field ? null : creating.problem?.message} />
			<Button type="submit" variant="primary" busy={creating.busy}>{t.share.create}</Button>
		</form>

		<section class="links" aria-labelledby="links">
			<h2 id="links" tabindex="-1" bind:this={list}>{t.share.links}</h2>
			{#if data.links.length}
				<ul>
					{#each data.links as { id, url, note, shownName, created, time, expiresOn } (id)}
						{@const link = { title: note ?? t.share.withoutNote, created, time }}
						<li>
							<h3 id="link-{id}" tabindex="-1" class="pair">
								{#if time}
									<span aria-hidden="true">{link.title}</span>
									<span class="visually-hidden">{t.share.made(link)}</span>
								{:else}
									<span>{link.title}</span>
								{/if}
								{#if shownName}
									<span class="second">
										{@render dot()}<span class="visually-hidden">{t.share.forVisitors}</span>
										{t.shared.heading(shownName)}
									</span>
								{/if}
							</h3>
							<p class="pair">
								<span>{t.share.createdOn(created, time)}</span>
								<span class="second">
									{@render dot()}{expiresOn === null ? t.share.worksForever : t.share.worksUntil(expiresOn)}
								</span>
							</p>
							<code>{url}</code>
							{#if asked === id}<Problem text={deleting.problem?.message} />{/if}
							<div class="buttons">
								{#if asked !== id}
									<div class="pass-on">
										{#if canSend}
											<IconButton
												icon={SHARE_ICON}
												label={t.share.send}
												description={t.share.sendNamed(link)}
												onclick={() => send(url, shownName)}
											/>
										{/if}
										<CopyButton icon value={url} label={t.share.copy} description={t.share.copyNamed(link)} />
										<!-- In a tab of its own: the page of visitors has no way back into the app. -->
										<IconButton
											icon={EYE}
											href={url}
											target="_blank"
											rel="noreferrer"
											label={t.share.preview}
											description={t.share.previewNamed(link)}
										/>
									</div>
								{/if}
								<Confirm
									icon={BIN}
									label={t.share.delete}
									description={t.share.deleteNamed(link)}
									question={t.share.deleteQuestion}
									busy={deleting.busy}
									bind:asking={() => asked === id, (open) => {
										asked = open ? id : null;
										deleting.problem = null;
									}}
								>
									<form
										method="POST"
										action="?/delete"
										use:enhance={deleting.send(async () => {
											await refreshAll();
											list?.focus();
											showToast(t.share.deleted);
										})}
									>
										<input type="hidden" name="id" value={id} />
										<Button type="submit" variant="danger" busy={deleting.busy}>{t.share.confirmDelete}</Button>
									</form>
								</Confirm>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<EmptyState title={t.share.emptyTitle} text={t.share.emptyText}>
					{#snippet picture()}<Poster game={samplePoster('train')} />{/snippet}
				</EmptyState>
			{/if}
		</section>
	</div>
</SubPage>
<LeaveGuard unsaved={differs(blank)} onItsWay={() => creating.busy && sent !== null && !differs(sent)} />

<style>
	.intro {
		max-width: 35rem;
	}
	.columns {
		display: grid;
		gap: var(--s6);
		min-width: 0;
	}
	.columns > form,
	.links {
		display: grid;
		gap: var(--s4);
		align-content: start;
		justify-items: start;
		min-width: 0;
	}
	.columns > form > :global(.field),
	.life {
		width: 100%;
	}
	.life {
		display: grid;
		gap: var(--s2);
	}
	h2 {
		font-size: var(--text-big);
		overflow-wrap: anywhere;
	}
	.links {
		gap: var(--s3);
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	/* The first line is enough to recognise it. To copy it by hand, a click selects all of it. */
	code {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 1;
		line-clamp: 1;
		margin-bottom: var(--s1);
		overflow: hidden;
		color: var(--muted);
		font-size: var(--text-small);
		word-break: break-all;
		user-select: all;
	}
	.buttons,
	.pass-on {
		display: flex;
	}
	.pass-on {
		/* The circles line up with the text, and the last one is not next to the one for deleting. */
		margin: 0 var(--s4) 0 calc((36px - var(--tap)) / 2);
	}
	.hint {
		color: var(--muted);
		font-size: var(--text-small);
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
	ul {
		width: 100%;
		padding: 0;
		list-style: none;
	}
	li {
		/* Room for the message at the bottom when a new link comes into view. */
		scroll-margin-bottom: calc(2 * var(--control));
		padding: var(--s3) 0;
		border-bottom: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	h3 {
		font-size: inherit;
	}
	/*
	 * Two things in one line, with a dot between them. If they do not fit, the second one starts a new line. Its dot is
	 * in the gap before it, so at the start of a line it is outside and cut off.
	 */
	.pair {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.1em;
		overflow-x: clip;
	}
	.pair > span {
		min-width: 0;
	}
	.pair > .second {
		position: relative;
	}
	h3 > .second {
		color: var(--muted);
		font-weight: 400;
	}
	.dot {
		position: absolute;
		right: 100%;
		/* As wide as the gap. */
		width: 1.1em;
		text-align: center;
	}
	li > p {
		margin-bottom: var(--s2);
		color: var(--muted);
		font-size: var(--text-small);
	}
	@media (min-width: 720px) {
		.columns {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
		}
		.links {
			padding: 0;
			border: 0;
		}
	}
</style>
