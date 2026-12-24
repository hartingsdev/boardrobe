<!-- Games without a play to choose from; the title opens the game. The buttons submit the selection. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import GameRow from '#lib/games/GameRow.svelte';
	import type { OpenRow } from '#lib/games/statistics-rows.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Problem from '#lib/ui/Problem.svelte';

	const t = useTexts();

	interface Props {
		rows: OpenRow[];
		/** Numbers of the selected games, including those this list does not show. */
		selected: number[];
		action: string;
		submit: SubmitFunction;
		busy: boolean;
		/** Why the last attempt did not work. */
		problem?: string;
		/** Show a button that selects all. */
		all?: boolean;
	}

	let { rows, selected = $bindable(), action, submit, busy, problem, all = false }: Props = $props();

	const toggle = (id: number, on: boolean) =>
		(selected = on ? [...selected, id] : selected.filter((other) => other !== id));
	const full = $derived(rows.every(({ game }) => selected.includes(game.id)));

	let form: HTMLFormElement;
	async function clear() {
		selected = [];
		await tick();
		// The button disappears along with the focus: continue at the start of the list.
		form.querySelector<HTMLElement>('input[type=checkbox]')?.focus();
	}
</script>

<form method="POST" {action} use:enhance={(input) => submit(input)} bind:this={form}>
	{#if all && rows.length}
		<div>
			<Button onclick={() => (selected = full ? [] : rows.map(({ game }) => game.id))}>
				{full ? t.stats.selectNone : t.stats.selectAll}
			</Button>
		</div>
	{/if}
	<ul>
		{#each rows as { game, playedBefore } (game.id)}
			<li>
				<label>
					<!-- No bind:group: it only knows the checkboxes of this list and would forget all others. -->
					<input
						type="checkbox"
						aria-label={game.title}
						bind:checked={() => selected.includes(game.id), (on) => toggle(game.id, on)}
					/>
				</label>
				<GameRow {game} href="/games/{game.id}">
					{#if playedBefore}<span>{t.stats.playedBefore}</span>{/if}
				</GameRow>
			</li>
		{:else}
			<li>{t.stats.allSorted}</li>
		{/each}
	</ul>
	{#each selected as id (id)}<input type="hidden" name="game" value={id} />{/each}
	<!-- The live region is there from the start: one that only appears along with its text often stays silent. -->
	<div class="count" class:idle={selected.length === 0}>
		<p aria-live="polite">{#if selected.length}{t.stats.selected(selected.length)}{/if}</p>
		{#if selected.length}<Button onclick={clear}>{t.stats.clearSelection}</Button>{/if}
	</div>
	{#if rows.length}
		<Problem text={problem} />
		<div class="buttons">
			<Button type="submit" name="played" value="yes" {busy}>{t.stats.playedBefore}</Button>
			<Button type="submit" name="played" value="no" {busy}>{t.stats.neverPlayed}</Button>
		</div>
	{/if}
</form>

<style>
	form {
		display: grid;
		gap: var(--s3);
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		min-height: var(--control);
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	/* Can be hit over the full height of the row. */
	label {
		flex: none;
		align-self: stretch;
		justify-content: center;
		width: var(--tap);
		margin: 0 var(--s1) 0 calc(-1 * var(--s3));
	}
	.count {
		align-items: center;
		font-weight: 600;
	}
	/* Without a selection the area is empty: it stays there for screen readers but takes no room in the grid
	   (and no gap before or after it). */
	.idle {
		position: absolute;
	}
	.count,
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
