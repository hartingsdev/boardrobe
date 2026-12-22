<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	const t = useTexts();

	let { data }: PageProps = $props();

	const restoring = new Sender(t);
</script>

<SubPage title={t.more.players}>
	<p>
		{t.players.intro}
	</p>
	<NamedList items={data.players} words={t.players} motif="agents">
		{#snippet extra(player, finish, sender)}
			<form
				method="POST"
				action="?/retire"
				use:enhance={sender.send(() => finish(t.players.retired(player.name)))}
			>
				<input type="hidden" name="id" value={player.id} />
				<p>{t.players.retireText}</p>
				<Button type="submit" disabled={sender.busy}>{t.players.retire}</Button>
			</form>
		{/snippet}
	</NamedList>

	{#if data.former.length}
		<section>
			<h2 id="former">{t.players.former}</h2>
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
								showToast(t.players.restored(name));
							})}
						>
							<input type="hidden" name="id" value={id} />
							<Button type="submit" aria-label={t.players.restoreNamed(name)} disabled={restoring.busy}>{t.players.restore}</Button>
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
