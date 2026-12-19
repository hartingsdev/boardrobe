<!--
	Verwaltet Dinge, die nur einen Namen haben (Standorte, Mitspieler): auflisten, anlegen, im Blatt
	umbenennen und löschen. Das Blatt steht als `?bearbeiten=<id>` in der Adresse. Die Seite braucht die
	Aktionen `anlegen`, `umbenennen` und `loeschen`.
-->
<script lang="ts" generics="T extends { id: number; name: string }">
	import { tick, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import NameForm from '#lib/games/NameForm.svelte';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import type { MotifName } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../LinkedSheet.svelte';

	interface Props {
		items: T[];
		/** Einzahl, etwa „Standort“. */
		noun: string;
		/** Was da steht, solange es keinen gibt. */
		empty: { title: string; text: string; motif: MotifName };
		/** Angaben unter dem Namen. */
		facts?: (item: T) => string;
		/** Weitere Aktion im Blatt; die Funktion schließt es nach Erfolg mit einer Meldung, fragt aber vorher, wenn ein geänderter Name im Feld steht. */
		extra?: Snippet<[T, (message: string) => Promise<void>, Sender]>;
	}

	let { items, noun, empty, facts, extra }: Props = $props();

	const editing = $derived(items.find(({ id }) => String(id) === page.url.searchParams.get('bearbeiten')));
	const sender = new Sender();
	/** Im Blatt steht ein geänderter Name, der beim Schließen verloren ginge. */
	let renaming = $state(false);

	/**
	 * Schließt das Blatt nach einer Aktion. Speichern und Löschen meinen das Blatt zu schließen, ein geänderter Name
	 * ist dann erledigt oder gegenstandslos. Eine weitere Aktion (`discards` falsch, etwa der Hauptstandort) betrifft
	 * den Namen nicht: Steht noch ein geänderter Name im Feld, fragt das Schließen wie sonst, bevor er verloren geht.
	 */
	async function finish(close: () => void, message: string, discards = true) {
		if (discards) renaming = false;
		close();
		await refreshAll();
		await tick();
		showToast(message);
	}
</script>

<NameForm
	action="?/anlegen"
	label="Neuer {noun}"
	submitLabel="{noun} anlegen"
	done={async (name) => {
		await refreshAll();
		showToast(`„${name}“ ist angelegt.`);
	}}
/>

{#if items.length}
	<ul>
		{#each items as item (item.id)}
			<li>
				<a href="?bearbeiten={item.id}" data-sveltekit-reset="false" onclick={() => (sender.problem = null)}>
					<span class="name">
						<b>{item.name}</b>
						{#if facts}<small>{facts(item)}</small>{/if}
					</span>
					<span class="edit">Bearbeiten</span>
				</a>
			</li>
		{/each}
	</ul>
{:else}
	<EmptyState title={empty.title} text={empty.text}>
		{#snippet picture()}<Poster game={samplePoster(empty.motif)} />{/snippet}
	</EmptyState>
{/if}

{#if editing}
	{#key editing.id}
		<LinkedSheet title={editing.name} back={page.url.pathname} unsaved={renaming}>
			{#snippet children(close)}
				{@const item = editing}
				{#if item}
					<div class="sheet">
						<NameForm
							action="?/umbenennen"
							label="Name"
							submitLabel="Speichern"
							id={item.id}
							value={item.name}
							bind:changed={renaming}
							done={() => finish(close, 'Gespeichert.')}
						/>
						{@render extra?.(item, (message) => finish(close, message, false), sender)}
						{#if sender.problem}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
						<Confirm label="Löschen" question="„{item.name}“ löschen?">
							<form
								method="POST"
								action="?/loeschen"
								use:enhance={sender.send(() => finish(close, `„${item.name}“ ist gelöscht.`))}
							>
								<input type="hidden" name="id" value={item.id} />
								<Button type="submit" variant="danger" disabled={sender.busy}>Ja, löschen</Button>
							</form>
						</Confirm>
					</div>
				{/if}
			{/snippet}
		</LinkedSheet>
	{/key}
{/if}

<style>
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		border-bottom: 1px solid var(--line);
	}
	a {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		min-height: 66px;
		padding: 9px 0;
		border-radius: var(--r-image);
		color: inherit;
		text-decoration: none;
	}
	.name {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	b {
		font-size: var(--text-strong);
		line-height: 1.2;
	}
	small {
		display: block;
		color: var(--muted);
		font-size: var(--text-small);
	}
	.edit {
		flex: none;
		font-weight: 600;
		text-decoration: underline;
	}
	.sheet {
		display: grid;
		gap: var(--s5);
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
</style>
