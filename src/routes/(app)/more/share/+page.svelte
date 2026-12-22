<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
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
	import Segmented from '#lib/ui/Segmented.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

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
	if (rejected?.message) creating.problem = { message: rejected.message, field: rejected.field ?? null };
	const deleting = new Sender(t);
	const draft = keepDraft(
		'link',
		() => $state.snapshot(values),
		(stored: typeof values) => {
			values = { ...blank, ...stored };
			restored = true;
		}
	);

	/** The entries again; a time that is not offered becomes the suggested one. */
	function known({ note, shownName, lifetime }: Record<keyof typeof blank, string>): typeof blank {
		return { note, shownName, lifetime: LINK_LIFETIMES.find((value) => value === lifetime) ?? blank.lifetime };
	}

	async function send(url: string, shownName: string | null) {
		try {
			await navigator.share({ url, title: t.shared.heading(shownName) });
		} catch (problem) {
			// Closing the choice of apps is not a failure.
			if ((problem as Error).name !== 'AbortError') showToast(t.share.sendFailed);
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

<SubPage title={t.share.title} wide>
	<p class="intro">{t.share.intro}</p>
	<div class="columns">
		<form
			method="POST"
			action="?/create"
			use:enhance={(input) => {
				restored = false;
				return creating.send(async (result) => {
					if (result.type !== 'success' || !result.data) return;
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
			{#if creating.problem && !creating.problem.field}<p class="problem" role="alert">{creating.problem.message}</p>{/if}
			<Button type="submit" variant="primary" disabled={creating.busy}>{t.share.create}</Button>
		</form>

		<section class="links" aria-labelledby="links">
			<h2 id="links" tabindex="-1" bind:this={list}>{t.share.links}</h2>
			{#if deleting.problem}<p class="problem" role="alert">{deleting.problem.message}</p>{/if}
			{#if data.links.length}
				<ul>
					{#each data.links as { id, url, note, shownName, created, time, expiresOn, expired } (id)}
						{@const link = { title: t.share.titled(note ?? t.share.withoutNote, time), created }}
						<li>
							<h3 id="link-{id}" tabindex="-1">{link.title}</h3>
							<p>
								{t.share.createdOn(created)}<br />
								{#if expiresOn === null}
									{t.share.worksForever}
								{:else if expired}
									<span class="expired">{t.share.expired(expiresOn)}</span>
								{:else}
									{t.share.worksUntil(expiresOn)}
								{/if}<br />
								{t.share.says(shownName)}
							</p>
							{#if url}<code>{url}</code>{/if}
							<div class="buttons">
								{#if url && asked !== id}
									{#if canSend}
										<Button aria-label={t.share.sendNamed(link)} onclick={() => send(url, shownName)}>{t.share.send}</Button>
									{/if}
									<CopyButton value={url} label={t.share.copy} description={t.share.copyNamed(link)} />
									<!-- In a tab of its own: the page of visitors has no way back into the app. -->
									<Button href={url} target="_blank" rel="noreferrer" aria-label={t.share.previewNamed(link)}>
										{t.share.preview}
									</Button>
								{/if}
								<Confirm
									label={t.share.delete}
									description={t.share.deleteNamed(link)}
									question={expired ? t.share.deleteExpiredQuestion : t.share.deleteQuestion}
									bind:asking={() => asked === id, (open) => (asked = open ? id : null)}
								>
									<form
										method="POST"
										action="?/delete"
										use:enhance={deleting.send(async () => {
											await refreshAll();
											list?.focus();
											showToast(expired ? t.share.deletedExpired : t.share.deleted);
										})}
									>
										<input type="hidden" name="id" value={id} />
										<Button type="submit" variant="danger" disabled={deleting.busy}>{t.share.confirmDelete}</Button>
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
		margin-bottom: var(--s3);
		overflow: hidden;
		color: var(--muted);
		font-size: var(--text-small);
		word-break: break-all;
		user-select: all;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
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
	li > p {
		margin-bottom: var(--s2);
		color: var(--muted);
		font-size: var(--text-small);
	}
	.expired {
		color: var(--danger);
		font-weight: 650;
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
