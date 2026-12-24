<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { formValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	const t = useTexts();

	let { data, form }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));

	/** The actions belong to the page of the game. */
	const action = (name: string) => `/games/${data.game.id}?/${name}${query.replace('?', '&')}`;
	const removal = new Sender(t);
	const remove = (message: string) =>
		removal.send(async (result) => {
			if (result.type !== 'redirect') return;
			await goto(result.location, { replace: true, refreshAll: true });
			// Only there, so that the page now visible reads it out.
			showToast(message);
		});

	const stored = $derived(formValues(data.game, data.everybody, t.formats.decimal));
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.gameForm.editTitleOf(data.game.title), app: appName })}</title></svelte:head>

<PageBar title={t.gameForm.editTitle} back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<GameForm
	values={form?.values ?? stored}
	before={form ? form.before : JSON.stringify(stored)}
	locations={data.locations}
	categories={data.categories}
	tags={data.tags}
	players={data.players}
	estimated={data.game.estimated}
	ratedOn={data.game.bggRatedOn}
	error={form}
	submitLabel={t.common.save}
	cancelHref="/games/{data.game.id}{query}"
	done={() => t.common.saved}
	picture={{ gameId: data.game.id, imageId: data.game.imageId }}
/>

{#if !data.hasPlays || !data.game.archivedAt}
	<div class="remove">
		{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
		{#if data.hasPlays}
			<p>{t.gameForm.archiveText}</p>
			<form
				method="POST"
				action={action('archive')}
				use:enhance={remove(t.gameForm.archived(data.game.title))}
			>
				<Button type="submit" busy={removal.busy}>{t.gameForm.archive}</Button>
			</form>
		{:else}
			<Confirm label={t.common.delete} question={t.common.deleteForGood(data.game.title)} busy={removal.busy}>
				<form
					method="POST"
					action={action('delete')}
					use:enhance={remove(t.common.deleted(data.game.title))}
				>
					<Button type="submit" variant="danger" busy={removal.busy}>{t.common.confirmDelete}</Button>
				</form>
			</Confirm>
		{/if}
	</div>
{/if}

<style>
	.remove {
		display: grid;
		gap: var(--s3);
		max-width: 36rem;
		margin-top: var(--s6);
		padding-top: var(--s5);
		border-top: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	.remove [role='alert'] {
		color: var(--danger);
		font-weight: 600;
	}
</style>
