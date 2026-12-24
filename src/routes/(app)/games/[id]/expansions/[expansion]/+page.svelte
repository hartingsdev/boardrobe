<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { expansionValues } from '#lib/games/expansion-form.js';
	import ExpansionForm from '#lib/games/ExpansionForm.svelte';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../../nav.js';

	const t = useTexts();

	let { data }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));
	const action = (name: string) => `?/${name}${query.replace('?', '&')}`;
	const removal = new Sender(t);
	const remove = removal.send(async (result) => {
		if (result.type !== 'redirect') return;
		const message = t.common.deleted(data.expansion.name);
		await goto(result.location, { replace: true, refreshAll: true });
		showToast(message);
	});
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.expansionForm.editTitleOf(data.expansion.name), app: appName })}</title></svelte:head>

<PageBar title={t.expansionForm.editTitle} back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<p class="game">{t.expansionForm.forGame(data.game.title)}</p>
{#key data.expansion.id}
	<ExpansionForm
		edits
		values={expansionValues(data.expansion)}
		action={action('save')}
		submitLabel={t.common.save}
		cancelHref="/games/{data.game.id}{query}"
		done={() => t.common.saved}
	/>
{/key}
<div class="remove">
	{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
	<Confirm label={t.common.delete} question={t.expansionForm.deleteQuestion} busy={removal.busy}>
		<form method="POST" action={action('delete')} use:enhance={remove}>
			<Button type="submit" variant="danger" busy={removal.busy}>{t.common.confirmDelete}</Button>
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
