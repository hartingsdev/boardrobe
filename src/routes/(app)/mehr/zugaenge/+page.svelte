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
	/** Der eben angelegte Schlüssel, nur hier im Speicher und nur bis zum Verlassen der Seite. */
	let created = $state.raw<{ name: string; secret: string } | null>(null);
	let panel = $state<HTMLElement>();
	let nameField = $state<HTMLInputElement>();
	/** Erst wenn das Formular im Hintergrund senden kann; anders lehnt der Server ab. */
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
		'schluessel',
		() => $state.snapshot(values),
		(stored: typeof values) => {
			values = stored;
			restored = true;
		}
	);
</script>

<!-- Auch „Zurück“ aus dem Zwischenspeicher des Browsers soll den Schlüssel nicht wieder zeigen. -->
<svelte:window onpagehide={() => (created = null)} />

<SubPage title="Zugänge für KI und API">
	<section>
		<h2>Claude verbinden</h2>
		<p>
			Lege in Claude einen eigenen Connector mit dieser Adresse an und trage in den erweiterten Einstellungen
			Client-ID und Geheimnis des Anmeldedienstes ein. Danach meldest du dich dort mit demselben Konto an wie
			hier.
		</p>
		<p>
			Client-ID und Geheimnis gibt dir die Person, die diese App betreibt. Ohne die beiden geht es mit einem
			Schlüssel (siehe unten), wenn dein Programm einen mitsenden kann, zum Beispiel Claude Code.
		</p>
		<code>{data.mcpUrl}</code>
		<CopyButton value={data.mcpUrl} label="Adresse kopieren" />
	</section>

	<section>
		<h2>Schlüssel</h2>
		<p>Für Programme, die sich nicht selbst anmelden können. Wer den Schlüssel hat, kommt an deine Daten.</p>
		{#if created}
			<div class="created" tabindex="-1" bind:this={panel}>
				<h3>Dein neuer Schlüssel „{created.name}“</h3>
				<p>Kopiere ihn jetzt. Er wird nicht noch einmal angezeigt.</p>
				<code>{created.secret}</code>
				<div class="buttons">
					<CopyButton value={created.secret} label="Schlüssel kopieren" />
					<Button onclick={finish}>Fertig</Button>
				</div>
			</div>
		{:else}
			<form
				method="POST"
				action="?/anlegen"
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
				<Field label="Wofür ist der Schlüssel?" hint="Etwa der Name des Programms." error={creating.problem?.message}>
					{#snippet children(control)}
						<input name="name" autocomplete="off" maxlength="200" bind:value={values.name} bind:this={nameField} {...control} />
					{/snippet}
				</Field>
				<label><input type="checkbox" name="readOnly" bind:checked={values.readOnly} /> Darf nur lesen</label>
				<Button type="submit" variant="primary" disabled={!ready || creating.busy}>Schlüssel anlegen</Button>
			</form>
		{/if}

		{#if revoking.problem}<p class="problem" role="alert">{revoking.problem.message}</p>{/if}
		{#if data.keys.length}
			<ul>
				{#each data.keys as { id, name, readOnly, created, lastUsed } (id)}
					<li>
						<b>{name}</b>
						<p>
							{readOnly ? 'Nur lesen' : 'Lesen und ändern'}, angelegt am {created}<br />
							{lastUsed ? `Zuletzt benutzt am ${lastUsed}` : 'Noch nie benutzt'}
						</p>
						<Confirm label="Widerrufen" description="Widerrufen: {name}" question="„{name}“ widerrufen? Programme mit diesem Schlüssel verlieren sofort den Zugang.">
							<form
								method="POST"
								action="?/widerrufen"
								use:enhance={revoking.send(async () => {
									document.getElementById('inhalt')?.focus({ preventScroll: true });
									await refreshAll();
									showToast(`„${name}“ ist widerrufen.`);
								})}
							>
								<input type="hidden" name="id" value={id} />
								<Button type="submit" variant="danger" disabled={revoking.busy}>Ja, widerrufen</Button>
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
