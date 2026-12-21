<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import { DEFAULT_LIFETIME, type Lifetime } from '#lib/shared/key-life.js';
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

	let { data }: PageProps = $props();

	let agent = $state<'claude' | 'claude-code' | 'codex' | 'other'>(untrack(() => (data.clientId ? 'claude' : 'claude-code')));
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
		await refreshAll();
	}
	async function finish() {
		created = null;
		await tick();
		nameField?.focus();
	}

	/** The one question that is open in the list, so that its buttons are the only ones of the key. */
	let asked = $state.raw<{ id: number; what: 'rotate' | 'revoke' } | null>(null);
	const isAsked = (id: number, what: 'rotate' | 'revoke') => asked?.id === id && asked.what === what;

	const creating = new Sender();
	const revoking = new Sender();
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
			<p>Your new key is already in the text below. Copy everything before you press “Done”.</p>
		{:else}
			<p>Create a key. It is shown only once, so keep the page open until you are done.</p>
			<Button onclick={toKeys}>Create a key</Button>
		{/if}
	</li>
{/snippet}

<SubPage title="Connect agent" wide>
	<p class="intro">
		Once connected, your AI agent can add games from a photo of your shelf. It can also look things up, log plays and fill
		in what is missing.
	</p>
	<div class="columns">
		<div class="guide">
			<Segmented
				label="Which agent do you use?"
				options={[
					{ value: 'claude', label: 'Claude' },
					{ value: 'claude-code', label: 'Claude Code' },
					{ value: 'codex', label: 'Codex' },
					{ value: 'other', label: 'Other' }
				]}
				bind:value={agent}
			/>
			{#if agent === 'claude' && !data.clientId}
				<p>
					Claude in the browser and on your phone can’t sign in to this app yet. Whoever runs it can set that up. Claude
					Code already works, with a key.
				</p>
			{:else}
				<ol>
					{#if agent === 'claude'}
						<li>
							<p>In Claude, go to “Connectors” and add a custom connector with this address:</p>
							{@render copy(data.mcpUrl, 'Copy address')}
						</li>
						<li>
							<p>Enter this client ID. Leave the secret empty.</p>
							{@render copy(data.clientId ?? '', 'Copy client ID')}
						</li>
						<li>
							<p>Press “Connect” and sign in with the same account as here. You don’t need a key.</p>
						</li>
					{:else if agent === 'claude-code'}
						{@render keyStep()}
						<li>
							<p>Run this command in the terminal:</p>
							{@render copy(
								`claude mcp add --transport http ${slug} ${data.mcpUrl} --header "Authorization: Bearer ${key}"`,
								'Copy command'
							)}
						</li>
					{:else if agent === 'codex'}
						{@render keyStep()}
						<li>
							<p>
								Put this line into the profile of your shell and open a new terminal. Codex needs the variable every time it
								starts:
							</p>
							{@render copy(`export ${variable}="${key}"`, 'Copy line')}
						</li>
						<li>
							<p>Run this command there:</p>
							{@render copy(
								`codex mcp add ${slug} --url ${data.mcpUrl} --bearer-token-env-var ${variable}`,
								'Copy command'
							)}
						</li>
					{:else}
						{@render keyStep()}
						<li>
							<p>Add a remote MCP server (“Streamable HTTP”) with this address:</p>
							{@render copy(data.mcpUrl, 'Copy address')}
						</li>
						<li>
							<p>Set this header. Some programs ask only for the key and call it “bearer token”.</p>
							{@render copy(`Authorization: Bearer ${key}`, 'Copy header')}
						</li>
					{/if}
					<li>
						<p>Try it out. Ask: “Which games do I have in {appName}?”</p>
					</li>
				</ol>
			{/if}
		</div>
		<section class="keys" aria-labelledby="keys">
			<h2 id="keys">Your keys</h2>
			<p>
				Keys are for agents and scripts that can’t sign in themselves. Whoever has a key can get at your data, so make one
				for each program. You can revoke it at any time.
			</p>
			{#if created}
				<div class="created" tabindex="-1" bind:this={panel}>
					<h3>Your new key “{created.name}”</h3>
					<p>Copy it now. It won’t be shown again.</p>
					<code>{created.secret}</code>
					<div class="buttons">
						<CopyButton value={created.secret} label="Copy key" />
						<Button onclick={finish}>Done</Button>
					</div>
				</div>
			{:else}
				<form
					method="POST"
					action="?/create"
					use:enhance={(input) => {
						restored = false;
						return creating.send(async (result) => {
							if (result.type !== 'success' || !result.data) return;
							values = { ...blank };
							await show({ name: result.data.name, secret: result.data.secret });
						}, draft)(input);
					}}
				>
					{#if restored}<p role="status">{KEPT}</p>{/if}
					<Field label="What is the key for?" hint="For example the name of the program." error={creating.at('name')}>
						{#snippet children(control)}
							<input name="name" autocomplete="off" maxlength="200" bind:value={values.name} bind:this={nameField} {...control} />
						{/snippet}
					</Field>
					<KeyLife bind:lifetime={values.lifetime} bind:until={values.until} today={data.today} sender={creating} />
					<label><input type="checkbox" name="readOnly" bind:checked={values.readOnly} /> Read only</label>
					{#if creating.problem && !creating.problem.field}<p class="problem" role="alert">{creating.problem.message}</p>{/if}
					<Button type="submit" variant="primary" disabled={!ready || creating.busy}>Create key</Button>
				</form>
			{/if}

			{#if revoking.problem}<p class="problem" role="alert">{revoking.problem.message}</p>{/if}
			{#if data.keys.length}
				<ul>
					{#each data.keys as { id, name, readOnly, created: createdOn, rotated, lastUsed, end, lifetime } (id)}
						<li>
							<b>{name}</b>
							<p>
								{readOnly ? 'Read only' : 'Read and change'}, created on {createdOn}{rotated ? `, rotated on ${rotated}` : ''}<br />
								{lastUsed ? `Last used on ${lastUsed}` : 'Never used'}<br />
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
										onrotated={show}
									/>
								{/if}
								{#if !isAsked(id, 'rotate')}
									<Confirm
										label="Revoke"
										description="Revoke: {name}"
										question="Revoke “{name}”? Programs with this key lose access immediately."
										bind:asking={() => isAsked(id, 'revoke'), (open) => (asked = open ? { id, what: 'revoke' } : null)}
									>
										<form
											method="POST"
											action="?/revoke"
											use:enhance={revoking.send(async () => {
												document.getElementById('content')?.focus({ preventScroll: true });
												await refreshAll();
												showToast(`“${name}” has been revoked.`);
											})}
										>
											<input type="hidden" name="id" value={id} />
											<Button type="submit" variant="danger" disabled={revoking.busy}>Yes, revoke</Button>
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
