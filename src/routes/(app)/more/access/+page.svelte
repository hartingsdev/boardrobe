<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import LeaveGuard from '#lib/games/LeaveGuard.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft } from '#lib/games/submit.js';
	import { DEFAULT_LIFETIME, type Lifetime } from '#lib/shared/key-life.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import CopyButton from '#lib/ui/CopyButton.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import SubPage from '../SubPage.svelte';
	import KeyLife from './KeyLife.svelte';
	import RotateKey from './RotateKey.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	const AGENTS = ['claude', 'claude-code', 'codex', 'other'] as const;
	let agent = $state<(typeof AGENTS)[number]>(untrack(() => (data.clientId ? 'claude' : 'claude-code')));
	/** Name of the server in the settings of programs, and the variable for its key. */
	const slug = appName.toLowerCase();
	const variable = `${appName.toUpperCase()}_KEY`;

	const blank = { name: '', readOnly: false, lifetime: DEFAULT_LIFETIME as Lifetime, until: '' };
	let values = $state({ ...blank });
	let restored = $state(false);
	/** The key just created or rotated, only here in memory and only until the page is left. */
	let created = $state.raw<{ name: string; secret: string } | null>(null);
	/** What the texts to copy contain: the new key as long as it is shown. */
	const key = $derived(created?.secret ?? 'YOUR_KEY');
	let panel = $state<HTMLElement>();
	let nameField = $state<HTMLInputElement>();
	/** Only once the form can be sent in the background; the server rejects it otherwise. */
	let ready = $state(false);
	onMount(() => void (ready = true));

	/** Leads to the form for a key, or to the key that has just been created. */
	const toKeys = () => (panel ?? nameField)?.focus();
	async function show(key: { name: string; secret: string }) {
		created = key;
		await tick();
		panel?.focus();
		// Not waited for: the key can be read, so nothing is on its way any more.
		void refreshAll();
	}
	async function finish() {
		created = null;
		await tick();
		nameField?.focus();
	}

	/** The one question that is open in the list, so that its buttons are the only ones of the key. */
	let asked = $state.raw<{ id: number; what: 'rotate' | 'revoke' } | null>(null);
	const isAsked = (id: number, what: 'rotate' | 'revoke') => asked?.id === id && asked.what === what;

	const creating = new Sender(t);
	const revoking = new Sender(t);
	/** Rotations that have been sent and not been answered yet. */
	let rotating = $state(0);
	function sentRotation() {
		rotating++;
		return () => void rotating--;
	}
	/** A key is on its way: leaving now would not stop that, only keep its secret from being seen. */
	const making = $derived(creating.busy || rotating > 0);
	let guard = $state<LeaveGuard>();
	// It failed while the question was open: there is nothing left to ask about.
	$effect(() => {
		if (!making && created === null && untrack(() => guard?.close())) void toError();
	});
	/** The question covered the field with the error when that wanted the focus. */
	async function toError() {
		await tick();
		document.querySelector<HTMLElement>('.keys [aria-invalid=true]')?.focus();
	}
	const draft = keepDraft(
		'key',
		() => $state.snapshot(values),
		(stored: typeof values) => {
			values = { ...blank, ...stored };
			restored = true;
		}
	);
</script>

<!-- “Back” from the browser's cache should not show the key again either. -->
<svelte:window onpagehide={() => (created = null)} />

{#snippet copy(value: string, label: string)}
	<div class="copy">
		<code>{value}</code>
		<CopyButton {value} {label} />
	</div>
{/snippet}

{#snippet keyStep()}
	<li>
		{#if created}
			<p>{t.access.keyCreated}</p>
		{:else}
			<p>{t.access.keyNeeded}</p>
			<Button onclick={toKeys}>{t.access.toKeys}</Button>
		{/if}
	</li>
{/snippet}

<SubPage title={t.access.title} wide>
	<p class="intro">
		{t.access.intro}
	</p>
	<div class="columns">
		<div class="guide">
			<Segmented
				label={t.access.askAgent}
				options={AGENTS.map((value) => ({ value, label: t.access.agents[value] }))}
				bind:value={agent}
			/>
			{#if agent === 'claude' && !data.clientId}
				<p>
					{t.access.claudeUnavailable}
				</p>
			{:else}
				<ol>
					{#if agent === 'claude'}
						<li>
							<p>{t.access.claudeAdd}</p>
							{@render copy(data.mcpUrl, t.access.copyAddress)}
						</li>
						<li>
							<p>{t.access.claudeClientId}</p>
							{@render copy(data.clientId ?? '', t.access.copyClientId)}
						</li>
						<li>
							<p>{t.access.claudeConnect}</p>
						</li>
					{:else if agent === 'claude-code'}
						{@render keyStep()}
						<li>
							<p>{t.access.runCommand}</p>
							{@render copy(
								`claude mcp add --transport http ${slug} ${data.mcpUrl} --header "Authorization: Bearer ${key}"`,
								t.access.copyCommand
							)}
						</li>
					{:else if agent === 'codex'}
						{@render keyStep()}
						<li>
							<p>
								{t.access.codexVariable}
							</p>
							{@render copy(`export ${variable}="${key}"`, t.access.copyLine)}
						</li>
						<li>
							<p>{t.access.codexCommand}</p>
							{@render copy(
								`codex mcp add ${slug} --url ${data.mcpUrl} --bearer-token-env-var ${variable}`,
								t.access.copyCommand
							)}
						</li>
					{:else}
						{@render keyStep()}
						<li>
							<p>{t.access.otherAdd}</p>
							{@render copy(data.mcpUrl, t.access.copyAddress)}
						</li>
						<li>
							<p>{t.access.otherHeader}</p>
							{@render copy(`Authorization: Bearer ${key}`, t.access.copyHeader)}
						</li>
					{/if}
					<li>
						<p>{t.access.tryOut(appName)}</p>
					</li>
				</ol>
			{/if}
		</div>
		<section class="keys" aria-labelledby="keys">
			<h2 id="keys">{t.access.keys}</h2>
			<p>
				{t.access.keysText}
			</p>
			{#if created}
				<div class="created" role="group" aria-labelledby="new-key" tabindex="-1" bind:this={panel}>
					<h3 id="new-key">{t.access.newKey(created.name)}</h3>
					<p>{t.access.copyNow}</p>
					<code>{created.secret}</code>
					<div class="buttons">
						<CopyButton value={created.secret} label={t.access.copyKey} />
						<Button onclick={finish}>{t.access.done}</Button>
					</div>
				</div>
			{:else}
				<form
					method="POST"
					action="?/create"
					{@attach creating.corrections}
					use:enhance={(input) => {
						// One key at a time: a second one would take the place of the first, which nobody has seen yet.
						if (making) return input.cancel();
						restored = false;
						return creating.send(async (result) => {
							if (result.type !== 'success' || !result.data) return;
							values = { ...blank };
							await show({ name: result.data.name, secret: result.data.secret });
						}, draft)(input);
					}}
				>
					{#if restored}<p role="status">{t.common.entriesKept}</p>{/if}
					<Field label={t.access.name} hint={t.access.nameHint} error={creating.at('name')}>
						{#snippet children(control)}
							<input name="name" autocomplete="off" maxlength="200" bind:value={values.name} bind:this={nameField} {...control} />
						{/snippet}
					</Field>
					<KeyLife bind:lifetime={values.lifetime} bind:until={values.until} today={data.today} sender={creating} />
					<label><input type="checkbox" name="readOnly" bind:checked={values.readOnly} /> {t.access.readOnly}</label>
					{#if creating.problem && !creating.problem.field}<p class="problem" role="alert">{creating.problem.message}</p>{/if}
					<Button type="submit" variant="primary" disabled={!ready} busy={making}>{t.access.create}</Button>
				</form>
			{/if}

			{#if revoking.problem}<p class="problem" role="alert">{revoking.problem.message}</p>{/if}
			{#if data.keys.length}
				<ul>
					{#each data.keys as { id, name, readOnly, created: createdOn, rotated, lastUsed, end, lifetime } (id)}
						<li>
							<b>{name}</b>
							<p>
								{t.access.facts({ readOnly, created: createdOn, rotated })}<br />
								{lastUsed ? t.access.lastUsed(lastUsed) : t.access.neverUsed}<br />
								<span class={end.state}>{end.text}</span>
							</p>
							<div class="buttons">
								<!-- Not while a new key is shown: it would disappear before it has been copied. -->
								{#if !created && !isAsked(id, 'revoke')}
									<RotateKey
										{id}
										{name}
										{lifetime}
										today={data.today}
										bind:asking={() => isAsked(id, 'rotate'), (open) => (asked = open ? { id, what: 'rotate' } : null)}
										locked={making}
										onsent={sentRotation}
										onrotated={show}
									/>
								{/if}
								{#if !isAsked(id, 'rotate')}
									<Confirm
										label={t.access.revoke}
										description={t.access.revokeNamed(name)}
										question={t.access.revokeQuestion(name)}
										busy={revoking.busy}
										bind:asking={() => isAsked(id, 'revoke'), (open) => (asked = open ? { id, what: 'revoke' } : null)}
									>
										<form
											method="POST"
											action="?/revoke"
											use:enhance={revoking.send(async () => {
												document.getElementById('content')?.focus({ preventScroll: true });
												await refreshAll();
												showToast(t.access.revoked(name));
											})}
										>
											<input type="hidden" name="id" value={id} />
											<Button type="submit" variant="danger" busy={revoking.busy}>{t.access.confirmRevoke}</Button>
										</form>
									</Confirm>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</SubPage>
<LeaveGuard
	bind:this={guard}
	unsaved={created !== null || making}
	title={created ? t.access.leaveTitle : t.access.leaveEarlyTitle}
	text={created ? t.access.copyNow : rotating ? t.access.leaveRotating : t.access.leaveCreating}
	stay={t.access.stay}
	leave={t.access.leave}
	onstay={() => panel?.focus()}
/>

<style>
	ol {
		display: grid;
		gap: var(--s4);
		width: 100%;
		padding: 0;
		counter-reset: step;
		list-style: none;
	}
	ol > li {
		position: relative;
		min-height: 34px;
		padding: 4px 0 0 48px;
		counter-increment: step;
	}
	ol > li::before {
		content: counter(step);
		position: absolute;
		top: 0;
		left: 0;
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: var(--brand);
		color: var(--on-brand);
		font-weight: 700;
	}
	ol > li,
	.keys,
	form,
	.created {
		display: grid;
		gap: var(--s3);
		justify-items: start;
		min-width: 0;
	}
	.keys h2 {
		font-size: var(--text-big);
		line-height: 34px;
	}
	.intro {
		max-width: 35rem;
	}
	.columns,
	.guide {
		display: grid;
		gap: var(--s5);
		min-width: 0;
	}
	.keys {
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	/* With enough room the keys stand on the left and the instructions on the right. */
	@media (min-width: 720px) {
		.columns {
			grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
			gap: var(--s6);
			align-items: start;
		}
		.guide {
			grid-area: 1 / 2;
		}
		.keys {
			grid-area: 1 / 1;
			padding: 0;
			border: 0;
		}
	}
	.keys > form,
	.keys > form > :global(.field) {
		width: 100%;
	}
	h3 {
		font-size: var(--text);
		overflow-wrap: anywhere;
	}
	code {
		max-width: 100%;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-card);
		background: var(--surface);
		font-size: var(--text-small);
		overflow-wrap: anywhere;
		white-space: pre-wrap;
		user-select: all;
	}
	.created {
		padding: var(--s4);
		border: 2px solid var(--ink);
		border-radius: var(--r-card);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.copy {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		align-items: center;
		max-width: 100%;
	}
	.soon,
	.expired {
		color: var(--ink);
		font-weight: 650;
	}
	.expired {
		color: var(--danger);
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
	ul li {
		padding: var(--s3) 0;
		border-bottom: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	ul li > p {
		margin-bottom: var(--s2);
		color: var(--muted);
		font-size: var(--text-small);
	}
</style>
