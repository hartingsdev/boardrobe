<script lang="ts">
	import { onMount, tick } from 'svelte';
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

	let { data }: PageProps = $props();

	const blank = { note: '', shownName: '', lifetime: DEFAULT_LINK_LIFETIME as LinkLifetime };
	let values = $state({ ...blank });
	let restored = $state(false);
	const end = $derived(lastDay(values.lifetime, data.today));

	/** The link just created, only here in memory and only until the page is left. */
	let created = $state.raw<{ url: string; title: string } | null>(null);
	/** It has been copied or handed to another app. */
	let kept = $state(false);
	/** Asks before a link disappears that nobody has kept. */
	let asking = $state(false);
	let panel = $state<HTMLElement>();
	let question = $state<HTMLElement>();
	let noteField = $state<HTMLInputElement>();
	let list = $state<HTMLElement>();
	/** Only once the form can be sent in the background; the server rejects it otherwise. */
	let ready = $state(false);
	/** Whether the system has a way of sharing: phones do, many computers don’t. */
	let canSend = $state(false);
	onMount(() => {
		ready = true;
		canSend = typeof navigator.share === 'function';
	});

	const creating = new Sender(t);
	const deleting = new Sender(t);
	const draft = keepDraft(
		'link',
		() => $state.snapshot(values),
		(stored: typeof values) => {
			values = { ...blank, ...stored };
			restored = true;
		}
	);

	async function send() {
		if (!created) return;
		try {
			await navigator.share(created);
			keep();
		} catch (problem) {
			// Closing the choice of apps is not a failure.
			if ((problem as Error).name !== 'AbortError') showToast(t.share.sendFailed);
		}
	}
	function keep() {
		kept = true;
		if (!asking) return;
		// The question is answered; its buttons go along with the focus.
		asking = false;
		panel?.focus();
	}
	async function finish() {
		if (!kept && !asking) {
			asking = true;
			await tick();
			question?.focus();
			return;
		}
		created = null;
		await tick();
		noteField?.focus();
	}
</script>

<!-- “Back” from the browser's cache should not show the link again either. -->
<svelte:window onpagehide={() => (created = null)} />

<SubPage title={t.share.title} wide>
	<p class="intro">{t.share.intro}</p>
	<div class="columns">
		{#if created}
			<section class="created" tabindex="-1" aria-labelledby="created" bind:this={panel}>
				<h2 id="created">{t.share.created}</h2>
				<code>{created.url}</code>
				{#if asking}
					<p class="question" tabindex="-1" bind:this={question}>{t.share.notCopied}</p>
					<div class="buttons">
						<CopyButton variant="primary" value={created.url} label={t.share.copy} oncopied={keep} />
						<Button onclick={finish}>{t.share.closeAnyway}</Button>
					</div>
				{:else}
					<p>{t.share.copyNow}</p>
					<div class="buttons">
						{#if canSend}<Button variant="primary" onclick={send}>{t.share.send}</Button>{/if}
						<CopyButton variant={canSend ? undefined : 'primary'} value={created.url} label={t.share.copy} oncopied={keep} />
						<Button onclick={finish}>{t.share.done}</Button>
					</div>
				{/if}
				<!-- In a tab of its own, so that the link stays here until it has been copied. -->
				<a href={created.url} target="_blank" rel="noopener noreferrer">{t.share.preview}</a>
			</section>
		{:else}
			<form
				method="POST"
				action="?/create"
				use:enhance={(input) => {
					restored = false;
					return creating.send(async (result) => {
						if (result.type !== 'success' || !result.data) return;
						created = { url: result.data.url, title: t.shared.heading(values.shownName.trim() || null) };
						kept = asking = false;
						values = { ...blank };
						await tick();
						panel?.focus();
						await refreshAll();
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
							bind:this={noteField}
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
				<Button type="submit" variant="primary" disabled={!ready || creating.busy}>{t.share.create}</Button>
			</form>
		{/if}

		<section class="links" aria-labelledby="links">
			<h2 id="links" tabindex="-1" bind:this={list}>{t.share.links}</h2>
			{#if deleting.problem}<p class="problem" role="alert">{deleting.problem.message}</p>{/if}
			{#if data.links.length}
				<p>{t.share.linksText}</p>
				<ul>
					{#each data.links as { id, note, shownName, created: createdOn, expiresOn, expired } (id)}
						{@const title = note ?? t.share.withoutNote}
						<li>
							<b>{title}</b>
							<p>
								{t.share.createdOn(createdOn)}<br />
								{#if expiresOn === null}
									{t.share.worksForever}
								{:else if expired}
									<span class="expired">{t.share.expired(expiresOn)}</span>
								{:else}
									{t.share.worksUntil(expiresOn)}
								{/if}<br />
								{t.share.says(shownName)}
							</p>
							<Confirm
								label={t.share.delete}
								description={t.share.deleteNamed({ title, created: createdOn })}
								question={expired ? t.share.deleteExpiredQuestion : t.share.deleteQuestion}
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
	.links,
	.created {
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
	.created {
		gap: var(--s3);
		padding: var(--s4);
		border: 2px solid var(--ink);
		border-radius: var(--r-card);
	}
	code {
		max-width: 100%;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-card);
		background: var(--surface);
		font-size: var(--text-small);
		overflow-wrap: anywhere;
		user-select: all;
	}
	.question {
		font-weight: 600;
	}
	.created a {
		display: flex;
		align-items: center;
		min-height: var(--tap);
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
		padding: var(--s3) 0;
		border-bottom: 1px solid var(--line);
		overflow-wrap: anywhere;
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
