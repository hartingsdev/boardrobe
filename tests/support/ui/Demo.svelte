<script lang="ts">
	import AppShell from '#lib/ui/AppShell.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Field from '#lib/ui/Field.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { ui } from '#lib/texts/en/common.js';
	import { setUiTexts } from '#lib/ui/texts.js';
	import { showProblem, showToast } from '#lib/ui/Toast.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	setUiTexts(ui);

	let open = $state(false);
	let mounted = $state(true);
	let count = $state(0);
	let time = $state('short');
	let only = $state(location.search === '?pressed');
	let locked = $state(false);
	let fixed = $state(true);
	let sent = $state('');
	const autofocus = location.search === '?autofocus';

	const counts = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: n ? String(n) : 'Any' }));
	const times = [
		{ value: 'any', label: 'Any' },
		{ value: 'short', label: '30 min' },
		{ value: 'medium', label: '1 hr' },
		{ value: 'long', label: '2 hrs' }
	];

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const data = new FormData(event.currentTarget as HTMLFormElement);
		sent = JSON.stringify([...data]);
	}
</script>

<AppShell
	title="Components"
	current={location.pathname}
	nav={[
		{ href: '/', label: 'Overview', icon: 'M4 12h16' },
		{ href: '/two', label: 'Two', icon: 'M12 4v16' }
	]}
>
	<PageBar title="Components">
		{#snippet action()}<Button onclick={() => (open = true)}>Open sheet</Button>{/snippet}
	</PageBar>
	<form class="stack" onsubmit={submit}>
		<Segmented label="Count" name="count" options={counts} bind:value={count} />
		<Segmented label="Time" name="time" options={times} bind:value={time} />
		<Toggle label="Only here" name="here" value="yes" bind:pressed={only} />
		<Toggle label="Locked" name="locked" value="yes" disabled bind:pressed={locked} />
		<Toggle label="Locked and pressed" name="fixed" value="yes" disabled bind:pressed={fixed} />
		<Field label="Title" hint="It is on the box" error="Please enter a title.">
			{#snippet children(control)}<input name="title" {...control} />{/snippet}
		</Field>
		<Field label="Place">
			{#snippet children(control)}
				<select name="place" {...control}><option>Here</option><option>There</option></select>
			{/snippet}
		</Field>
		<Button type="submit" variant="primary">Save</Button>
		<Button variant="danger">Delete</Button>
		<Button href="/two">Next</Button>
	</form>
	<label><input type="checkbox" /> Plain checkbox</label>
	<label><input type="radio" /> Plain radio button</label>
	<output data-testid="values">{JSON.stringify([count, time, only])}</output>
	<output data-testid="sent">{sent}</output>
	<EmptyState title="Nothing here yet" text="Create the first entry.">
		{#snippet action()}
			<Button onclick={() => showToast('Outside')}>Notify</Button>
			<Button onclick={() => showProblem('Broken')}>Notify of a problem</Button>
		{/snippet}
	</EmptyState>
	<div style="height: 1200px"></div>
</AppShell>

{#if mounted}
	<Sheet bind:open title="A sheet">
		<div class="stack">
			<p>Content of the sheet</p>
			<Field label="Note">
				{#snippet children(control)}
					<!-- svelte-ignore a11y_autofocus -->
					<input {...control} {autofocus} />
				{/snippet}
			</Field>
			<Button variant="primary" onclick={() => showToast('Saved')}>Notify in the sheet</Button>
			<Button
				onclick={() => {
					open = false;
					showToast('Done');
				}}>Done</Button
			>
			<Button onclick={() => (mounted = false)}>Remove sheet</Button>
		</div>
	</Sheet>
{/if}

<style>
	.stack {
		display: grid;
		gap: var(--s4);
	}
</style>
