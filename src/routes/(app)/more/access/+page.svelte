<script lang="ts">
	import { onMount, tick } from 'svelte';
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

	let { data }: PageProps = $props();

	let values = $state({ name: '', readOnly: false });
	let restored = $state(false);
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
		}
	);
</script>

<!-- “Back” from the browser's cache should not show the key again either. -->
<svelte:window onpagehide={() => (created = null)} />

<SubPage title="Access for AI and API">
	<section>
		<h2>Connect Claude</h2>
		<p>
			Create a custom connector in Claude with this address and enter the client ID and secret of the sign-in
			service in the advanced settings. Then sign in there with the same account as
			here.
		</p>
		<p>
			You get the client ID and secret from the person who runs this app. Without them, you can use a
			key (see below) if your program can send one along, for example Claude Code.
		</p>
		<code>{data.mcpUrl}</code>
		<CopyButton value={data.mcpUrl} label="Copy address" />
	</section>

	<section>
		<h2>Keys</h2>
		<p>For programs that can’t sign in themselves. Whoever has the key can get at your data.</p>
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
	</section>
</SubPage>

<style>
	section,
	section > form,
	.created {
		display: grid;
		gap: var(--s3);
		justify-items: start;
		min-width: 0;
	}
	section + section {
		margin-top: var(--s4);
	}
	section > form,
	section > form > :global(.field) {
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
</style>
