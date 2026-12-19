<script lang="ts">
	import AppShell from '#lib/ui/AppShell.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	let open = $state(false);
	let mounted = $state(true);
	let count = $state(0);
	let time = $state('kurz');
	let only = $state(location.search === '?gedrueckt');
	let locked = $state(false);
	let fixed = $state(true);
	let sent = $state('');
	const autofocus = location.search === '?autofokus';

	const counts = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: n ? String(n) : 'Alle' }));
	const times = [
		{ value: 'egal', label: 'Egal' },
		{ value: 'kurz', label: '30 min' },
		{ value: 'mittel', label: '1 Std.' },
		{ value: 'lang', label: '2 Std.' }
	];

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const data = new FormData(event.currentTarget as HTMLFormElement);
		sent = JSON.stringify([...data]);
	}
</script>

{#snippet detail()}<h2>Detailspalte</h2>{/snippet}

<AppShell
	title="Bausteine"
	current={location.pathname}
	nav={[
		{ href: '/', label: 'Übersicht' },
		{ href: '/zwei', label: 'Zwei' }
	]}
	{detail}
>
	<div class="page-head">
		<h1>Bausteine</h1>
		<Button onclick={() => (open = true)}>Blatt öffnen</Button>
	</div>
	<form class="stack" onsubmit={submit}>
		<Segmented label="Anzahl" name="anzahl" options={counts} bind:value={count} />
		<Segmented label="Dauer" name="dauer" options={times} bind:value={time} />
		<Toggle label="Nur hier" name="hier" value="ja" bind:pressed={only} />
		<Toggle label="Gesperrt" name="gesperrt" value="ja" disabled bind:pressed={locked} />
		<Toggle label="Gesperrt und gedrückt" name="fest" value="ja" disabled bind:pressed={fixed} />
		<Field label="Titel" hint="Steht auf der Packung" error="Bitte gib einen Titel an.">
			{#snippet children(control)}<input name="titel" {...control} />{/snippet}
		</Field>
		<Field label="Ort">
			{#snippet children(control)}
				<select name="ort" {...control}><option>Hier</option><option>Dort</option></select>
			{/snippet}
		</Field>
		<Button type="submit" variant="primary">Speichern</Button>
		<Button variant="danger">Löschen</Button>
		<Button href="/zwei">Weiter</Button>
	</form>
	<label><input type="checkbox" /> Nackt als Kästchen</label>
	<label><input type="radio" /> Nackt als Radioknopf</label>
	<output data-testid="werte">{JSON.stringify([count, time, only])}</output>
	<output data-testid="gesendet">{sent}</output>
	<EmptyState title="Noch nichts da" text="Leg den ersten Eintrag an.">
		{#snippet action()}<Button onclick={() => showToast('Außerhalb')}>Melden</Button>{/snippet}
	</EmptyState>
	<div style="height: 1200px"></div>
</AppShell>

{#if mounted}
	<Sheet bind:open title="Ein Blatt">
		<div class="stack">
			<p>Inhalt des Blatts</p>
			<Field label="Notiz">
				{#snippet children(control)}
					<!-- svelte-ignore a11y_autofocus -->
					<input {...control} {autofocus} />
				{/snippet}
			</Field>
			<Button variant="primary" onclick={() => showToast('Gespeichert')}>Melden im Blatt</Button>
			<Button
				onclick={() => {
					open = false;
					showToast('Fertig');
				}}>Fertig</Button
			>
			<Button onclick={() => (mounted = false)}>Blatt entfernen</Button>
		</div>
	</Sheet>
{/if}

<style>
	.stack {
		display: grid;
		gap: var(--s4);
	}
</style>
