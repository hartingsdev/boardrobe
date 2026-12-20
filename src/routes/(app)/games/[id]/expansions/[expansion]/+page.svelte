<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { expansionValues } from '#lib/games/expansion-form.js';
	import ExpansionForm from '#lib/games/ExpansionForm.svelte';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../../nav.js';

	let { data }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));
	const action = (name: string) => `?/${name}${query.replace('?', '&')}`;
	const removal = new Sender();
	const remove = removal.send(async (result) => {
		if (result.type !== 'redirect') return;
		const message = `“${data.expansion.name}” has been deleted.`;
		await goto(result.location, { replace: true, refreshAll: true });
		showToast(message);
	});
</script>

<svelte:head><title>Edit {data.expansion.name} – {appName}</title></svelte:head>

<PageBar title="Edit expansion" back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<p class="game">For {data.game.title}</p>
{#key data.expansion.id}
	<ExpansionForm
		values={expansionValues(data.expansion)}
		action={action('save')}
		submitLabel="Save"
		cancelHref="/games/{data.game.id}{query}"
		done={() => 'Saved.'}
	/>
{/key}
<div class="remove">
	{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
	<Confirm label="Delete" question="Delete this expansion? Plays in which it was used keep its name.">
		<form method="POST" action={action('delete')} use:enhance={remove}>
			<Button type="submit" variant="danger" disabled={removal.busy}>Yes, delete</Button>
		</form>
	</Confirm>
</div>

<style>
	.game {
		margin-bottom: var(--s4);
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.remove {
		max-width: 36rem;
		margin-top: var(--s5);
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	.remove [role='alert'] {
		margin-bottom: var(--s2);
		color: var(--danger);
		font-weight: 600;
	}
</style>
