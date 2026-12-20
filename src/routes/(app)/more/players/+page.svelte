<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Sender } from '#lib/games/sender.svelte.js';
	import Button from '#lib/ui/Button.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const restoring = new Sender();
</script>

<SubPage title="People">
	<p>
		Who plays regularly. They can be picked for a play with a single tap. Guests who only join once are added while logging
		the play and don’t appear here.
	</p>
	<NamedList
		items={data.players}
		noun="player"
		empty={{
			title: 'Nobody added yet',
			text: 'Everyone listed here can be picked for a play with a single tap.',
			motif: 'agents'
		}}
	>
		{#snippet extra(player, finish, sender)}
			<form
				method="POST"
				action="?/retire"
				use:enhance={sender.send(() => finish(`“${player.name}” is no longer on the list.`))}
			>
				<input type="hidden" name="id" value={player.id} />
				<p>No longer plays regularly? Old plays keep the name, and you can undo it at any time.</p>
				<Button type="submit" disabled={sender.busy}>Take off the list</Button>
			</form>
		{/snippet}
	</NamedList>

	{#if data.former.length}
		<section>
			<h2 id="former">No longer on the list</h2>
			{#if restoring.problem}<p class="problem" role="alert">{restoring.problem.message}</p>{/if}
			<ul aria-labelledby="former">
				{#each data.former as { id, name } (id)}
					<li>
						<span>{name}</span>
						<form
							method="POST"
							action="?/restore"
							use:enhance={restoring.send(async () => {
								// The button disappears along with the focus: continue at the start of the content.
								document.getElementById('content')?.focus({ preventScroll: true });
								await refreshAll();
								showToast(`“${name}” is back on the list.`);
							})}
						>
							<input type="hidden" name="id" value={id} />
							<Button type="submit" aria-label="Put back: {name}" disabled={restoring.busy}>Put back</Button>
						</form>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</SubPage>

<style>
	form {
		display: grid;
		gap: var(--s3);
		justify-items: start;
	}
	form p {
		color: var(--muted);
	}
	h2 {
		font-size: var(--text-big);
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		padding: var(--s2) 0;
		border-bottom: 1px solid var(--line);
	}
	span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li form {
		flex: none;
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
</style>
