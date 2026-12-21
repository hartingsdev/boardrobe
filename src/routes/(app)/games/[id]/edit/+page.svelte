<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { filterQuery, parseFilter } from '#lib/games/filter.js';
	import { formValues } from '#lib/games/form.js';
	import GameForm from '#lib/games/GameForm.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import PageBar from '#lib/ui/PageBar.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../../../nav.js';

	let { data, form }: PageProps = $props();

	const query = $derived(filterQuery(parseFilter(page.url.searchParams)));

	/** The actions belong to the page of the game. */
	const action = (name: string) => `/games/${data.game.id}?/${name}${query.replace('?', '&')}`;
	const removal = new Sender();
	const remove = (message: string) =>
		removal.send(async (result) => {
			if (result.type !== 'redirect') return;
			await goto(result.location, { replace: true, refreshAll: true });
			// Only there, so that the page now visible reads it out.
			showToast(message);
		});
</script>

<svelte:head><title>Edit {data.game.title} – {appName}</title></svelte:head>

<PageBar title="Edit game" back={{ href: `/games/${data.game.id}${query}`, label: data.game.title }} />
<GameForm
	values={form?.values ?? formValues(data.game, data.everybody)}
	before={form ? form.before : JSON.stringify(formValues(data.game, data.everybody))}
	locations={data.locations}
	categories={data.categories}
	tags={data.tags}
	players={data.players}
	estimated={data.game.estimated}
	ratedOn={data.game.bggRatedOn}
	error={form}
	submitLabel="Save"
	cancelHref="/games/{data.game.id}{query}"
	done={() => 'Saved.'}
	picture={{ gameId: data.game.id, imageId: data.game.imageId }}
/>

{#if !data.hasPlays || !data.game.archivedAt}
	<div class="remove">
		{#if removal.problem}<p role="alert">{removal.problem.message}</p>{/if}
		{#if data.hasPlays}
			<p>An archived game leaves the shelf. Its plays stay, and you can bring it back under “My stuff”.</p>
			<form
				method="POST"
				action={action('archive')}
				use:enhance={remove(`“${data.game.title}” is now in the archive.`)}
			>
				<Button type="submit" disabled={removal.busy}>Archive</Button>
			</form>
		{:else}
			<Confirm label="Delete" question="Delete “{data.game.title}” for good?">
				<form
					method="POST"
					action={action('delete')}
					use:enhance={remove(`“${data.game.title}” has been deleted.`)}
				>
					<Button type="submit" variant="danger" disabled={removal.busy}>Yes, delete</Button>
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
