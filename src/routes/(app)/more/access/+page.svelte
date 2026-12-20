<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepDraft, KEPT } from '#lib/games/submit.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import CopyButton from '#lib/ui/CopyButton.svelte';
	import Field from '#lib/ui/Field.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../nav.js';

	let { data }: PageProps = $props();

	let values = $state({ name: '', readOnly: false });
	let restored = $state(false);
	/** Open from the start for whoever already has keys. */
	let developers = $state(untrack(() => data.keys.length > 0));
	/** The key just created, only here in memory and only until the page is left. */
	let created = $state.raw<{ name: string; secret: string } | null>(null);
	let panel = $state<HTMLElement>();
	let nameField = $state<HTMLInputElement>();
	/** Only once the form can be sent in the background; the server rejects it otherwise. */
	let ready = $state(false);
	onMount(() => void (ready = true));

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
			values = stored;
			restored = true;
			developers = true;
		}
	);
</script>

<!-- “Back” from the browser's cache should not show the key again either. -->
<svelte:window onpagehide={() => (created = null)} />

<SubPage title="Connect Claude">
	<p>
		Once connected, you can send Claude a photo of your shelf and it adds the games for you. It can also look things up,
		log plays and fill in what is missing.
	</p>
	<ol>
		<li>
			<h2>Add a connector</h2>
			<p>In Claude, open the settings, go to “Connectors” and add a custom connector. Call it {appName} and paste this address:</p>
			<code>{data.mcpUrl}</code>
			<CopyButton value={data.mcpUrl} label="Copy address" />
		</li>
		<li>
			{#if data.clientId}
				<h2>Enter the client ID</h2>
				<p>Choose your own OAuth client, or open the advanced settings, and paste this ID:</p>
				<code>{data.clientId}</code>
				<CopyButton value={data.clientId} label="Copy client ID" />
				<p>Leave the secret empty, unless the person who runs this app gave you one.</p>
			{:else}
				<h2>Enter client ID and secret</h2>
				<p>You get both from the person who runs this app. They go into the advanced settings of the connector.</p>
			{/if}
		</li>
		<li>
			<h2>Sign in</h2>
			<p>
				Press “Connect” and sign in with the same account as here. Then try it out and write to Claude: “Which games do I
				have in {appName}?”
			</p>
		</li>
	</ol>

	<details bind:open={developers}>
		<summary><h2>For developers</h2></summary>
		<div class="keys">
		<p>
			Keys are for scripts and programs that can’t sign in themselves, for example Claude Code. Whoever has a key can get
			at your data.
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
						created = { name: result.data.name, secret: result.data.secret };
						values = { name: '', readOnly: false };
						await tick();
						panel?.focus();
						await refreshAll();
					}, draft)(input);
				}}
			>
				{#if restored}<p role="status">{KEPT}</p>{/if}
				<Field label="What is the key for?" hint="For example the name of the program." error={creating.problem?.message}>
					{#snippet children(control)}
						<input name="name" autocomplete="off" maxlength="200" bind:value={values.name} bind:this={nameField} {...control} />
					{/snippet}
				</Field>
				<label><input type="checkbox" name="readOnly" bind:checked={values.readOnly} /> Read only</label>
				<Button type="submit" variant="primary" disabled={!ready || creating.busy}>Create key</Button>
			</form>
		{/if}

		{#if revoking.problem}<p class="problem" role="alert">{revoking.problem.message}</p>{/if}
		{#if data.keys.length}
			<ul>
				{#each data.keys as { id, name, readOnly, created, lastUsed } (id)}
					<li>
						<b>{name}</b>
						<p>
							{readOnly ? 'Read only' : 'Read and change'}, created on {created}<br />
							{lastUsed ? `Last used on ${lastUsed}` : 'Never used'}
						</p>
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
					</li>
				{/each}
			</ul>
		{/if}
		</div>
	</details>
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
	.keys,
	form,
	.created {
		display: grid;
		gap: var(--s3);
		justify-items: start;
		min-width: 0;
	}
	ol h2,
	summary h2 {
		font-size: var(--text-big);
		line-height: 34px;
	}
	details {
		padding-top: var(--s3);
		border-top: 1px solid var(--line);
	}
	summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: var(--control);
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary::after {
		content: '';
		width: 10px;
		height: 10px;
		margin-right: var(--s2);
		border: solid currentColor;
		border-width: 0 2px 2px 0;
		rotate: 45deg;
	}
	details[open] summary::after {
		rotate: 225deg;
	}
	.keys {
		padding-top: var(--s2);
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
