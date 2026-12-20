<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import { DEFAULT_LIFETIME, type Lifetime } from '#lib/key-life.js';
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

	let agent = $state<'claude' | 'codex' | 'other'>('claude');
	/** Name of the server in the settings of programs, and the variable for its key. */
	const slug = appName.toLowerCase();
	const variable = `${appName.toUpperCase()}_KEY`;

	const blank = { name: '', readOnly: false, lifetime: DEFAULT_LIFETIME as Lifetime, until: '' };
	let values = $state({ ...blank });
	let restored = $state(false);
	/** The key just created or rotated, only here in memory and only until the page is left. */
	let created = $state.raw<{ name: string; secret: string; old?: string } | null>(null);
	let panel = $state<HTMLElement>();
	let nameField = $state<HTMLInputElement>();
	/** Only once the form can be sent in the background; the server rejects it otherwise. */
	let ready = $state(false);
	onMount(() => void (ready = true));

	/** Leads to the form for a key, or to the key that has just been created. */
	const toKeys = () => (panel ?? nameField)?.focus();
	async function show(key: { name: string; secret: string; old?: string }) {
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
	<code>{value}</code>
	<CopyButton {value} {label} />
{/snippet}

{#snippet keyStep()}
	<li>
		<h2>Create a key</h2>
		<p>The key signs the agent in as you. It is shown only once, so keep the page open until you are done.</p>
		<Button onclick={toKeys}>Create a key</Button>
	</li>
{/snippet}

{#snippet tryStep()}
	<li>
		<h2>Try it out</h2>
		<p>Ask: “Which games do I have in {appName}?”</p>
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
					{ value: 'codex', label: 'Codex' },
					{ value: 'other', label: 'Other' }
				]}
				bind:value={agent}
			/>

			{#if agent === 'claude'}
				{#if data.clientId}
					<p>For Claude in the browser, on your computer and on your phone.</p>
					<ol>
						<li>
							<h2>Add a connector</h2>
							<p>In Claude, go to “Connectors” and add a custom connector. Call it {appName} and paste this address:</p>
							{@render copy(data.mcpUrl, 'Copy address')}
						</li>
						<li>
							<h2>Enter the client ID</h2>
							<p>As the sign-in method, choose OAuth with your own OAuth client, and paste this ID. Leave the secret empty.</p>
							{@render copy(data.clientId, 'Copy client ID')}
						</li>
						<li>
							<h2>Sign in</h2>
							<p>Press “Connect” and sign in with the same account as here.</p>
						</li>
						{@render tryStep()}
					</ol>
				{:else}
					<p class="note">
						Claude in the browser and on your phone can’t connect to this app yet: whoever runs it has to set that up first.
						Claude Code already works, with a key.
					</p>
				{/if}
				<section class="more">
					<h2>Claude Code</h2>
					<p>In the terminal it works with a key. Create one under “Your keys” and put it into this command:</p>
					{@render copy(
						`claude mcp add --transport http ${slug} ${data.mcpUrl} --header "Authorization: Bearer YOUR_KEY"`,
						'Copy command'
					)}
				</section>
			{:else if agent === 'codex'}
				<ol>
					{@render keyStep()}
					<li>
						<h2>Store the key</h2>
						<p>Put it into an environment variable, for example in the profile of your shell, and open a new terminal:</p>
						{@render copy(`export ${variable}="YOUR_KEY"`, 'Copy line')}
					</li>
					<li>
						<h2>Add the server</h2>
						<p>Add these lines to the file ~/.codex/config.toml and start Codex again:</p>
						{@render copy(
							`[mcp_servers.${slug}]\nurl = "${data.mcpUrl}"\nbearer_token_env_var = "${variable}"`,
							'Copy lines'
						)}
					</li>
					{@render tryStep()}
				</ol>
			{:else}
				<p>Any agent works that can use a remote MCP server (“Streamable HTTP”) and send a header of your choice.</p>
				<ol>
					{@render keyStep()}
					<li>
						<h2>Add the server</h2>
						<p>Enter this address as a remote MCP server:</p>
						{@render copy(data.mcpUrl, 'Copy address')}
					</li>
					<li>
						<h2>Send the key along</h2>
						<p>Set this header, with your key in it. Some programs ask only for the key and call it “bearer token”.</p>
						{@render copy('Authorization: Bearer YOUR_KEY', 'Copy header')}
					</li>
					{@render tryStep()}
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
					<p>Copy it now. It won’t be shown again.{#if created.old}{' '}{created.old}{/if}</p>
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
					{#each data.keys as { id, name, readOnly, created: createdOn, rotated, lastUsed, end, lifetime, oldUntil } (id)}
						<li>
							<b>{name}</b>
							<p>
								{readOnly ? 'Read only' : 'Read and change'}, created on {createdOn}{rotated ? `, rotated on ${rotated}` : ''}<br />
								{lastUsed ? `Last used on ${lastUsed}` : 'Never used'}<br />
								<span class={end.state}>{end.text}</span>
								{#if oldUntil}<br />The old key works until {oldUntil}{/if}
							</p>
							<div class="buttons">
								<!-- Not while a new key is shown: it would disappear before it has been copied. -->
								{#if !created}
									<RotateKey {id} {name} {lifetime} expired={end.state === 'expired'} today={data.today} onrotated={show} />
								{/if}
								<Confirm label="Revoke" description="Revoke: {name}" question="Revoke “{name}”? Programs with this key lose access immediately.">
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
		gap: var(--s5);
		padding: 0;
		counter-reset: step;
		list-style: none;
	}
	ol > li {
		position: relative;
		padding-left: 48px;
		counter-increment: step;
	}
	ol > li::before {
		content: counter(step);
		position: absolute;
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
	.more,
	.keys,
	form,
	.created {
		display: grid;
		gap: var(--s3);
		justify-items: start;
		min-width: 0;
	}
	ol h2,
	.more h2,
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
	.note {
		padding: var(--s4);
		border-radius: var(--r-card);
		background: var(--surface);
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
