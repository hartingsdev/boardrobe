<script lang="ts">
	import { untrack } from 'svelte';
	import type { SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import Poster from '#lib/games/Poster.svelte';
	import { samplePoster } from '#lib/games/poster.js';
	import PickList from '#lib/games/PickList.svelte';
	import RankList from '#lib/games/RankList.svelte';
	import { Sender } from '#lib/games/sender.svelte.js';
	import { keepListed } from '#lib/games/statistics-rows.js';
	import { keepDraft } from '#lib/games/submit.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import LinkedSheet from '../LinkedSheet.svelte';
	import type { PageProps } from './$types';
	import { appName } from '../../nav.js';

	let { data }: PageProps = $props();

	const SHORT = 5;
	const titles = {
		oft: 'Am häufigsten gespielt',
		lange: 'Lange nicht gespielt',
		nie: 'Noch nie gespielt',
		offen: 'Noch keine Partie eingetragen'
	};
	type List = keyof typeof titles;

	const id = $props.id();
	/** Die ganze Liste, die als Blatt offen ist, aus der Adresse. */
	const open = $derived.by(() => {
		const name = page.url.searchParams.get('liste') ?? '';
		return Object.hasOwn(titles, name) ? (name as List) : null;
	});
	const hasPlays = $derived(data.oft.length > 0);
	const hasGames = $derived(hasPlays || data.nie.length > 0 || data.offen.length > 0);

	let selected = $state<number[]>([]);
	// Wird die Liste neu geladen (anderer Tab, anderes Konto), fallen Spiele heraus, die nicht mehr in ihr
	// stehen: Sie würden sonst mitgezählt und mitgesendet, ohne dass jemand sie sieht.
	$effect(() => {
		const kept = keepListed(untrack(() => selected), data.offen);
		if (kept !== untrack(() => selected)) selected = kept;
	});
	const sender = new Sender();
	const draft = keepDraft(
		'auswahl',
		() => $state.snapshot(selected),
		(stored: number[]) => (selected = stored.filter((game) => data.offen.some((row) => row.game.id === game)))
	);

	const mark: SubmitFunction = (input) => {
		if (selected.length === 0) {
			showToast('Wähle zuerst Spiele aus.');
			return input.cancel();
		}
		const count = selected.length === 1 ? '1 Spiel' : `${selected.length} Spiele`;
		const played = input.formData.get('gespielt') === 'ja';
		return sender.send(async () => {
			await refreshAll();
			selected = [];
			showToast(`${count}: ${played ? 'schon gespielt' : 'noch nie gespielt'}`);
		}, draft)(input);
	};
</script>

<svelte:head><title>Statistik – {appName}</title></svelte:head>

{#snippet section(name: List, total: number)}
	<section aria-labelledby="{id}-{name}">
		<h2 id="{id}-{name}">{titles[name]}</h2>
		{#if name === 'offen'}
			<p>Wähle Spiele aus und sag, ob ihr sie schon gespielt habt, bevor es die App gab.</p>
			{@render pick(SHORT)}
		{:else if total}
			<RankList rows={data[name].slice(0, SHORT)} winner={name === 'oft'} />
		{:else}
			<p>Alle Spiele waren schon auf dem Tisch.</p>
		{/if}
		{#if total > SHORT}
			<div class="all">
				<Button href="/statistik?liste={name}" data-sveltekit-reset="false">Alle {total} Spiele anzeigen</Button>
			</div>
		{/if}
	</section>
{/snippet}

{#snippet pick(limit?: number)}
	{#if sender.problem}<p class="problem" role="alert">{sender.problem.message}</p>{/if}
	<PickList
		rows={data.offen.slice(0, limit)}
		bind:selected
		action="?/markieren"
		submit={mark}
		busy={sender.busy}
		all={limit === undefined}
	/>
{/snippet}

<div class="page-head"><h1>Statistik</h1></div>

{#if !hasGames}
	<EmptyState title="Noch nichts zu zählen" text="Leg zuerst ein Spiel an und trag eure erste Partie ein.">
		{#snippet picture()}<Poster game={samplePoster('krone')} />{/snippet}
		{#snippet action()}<Button variant="primary" href="/spiele">Zu den Spielen</Button>{/snippet}
	</EmptyState>
{:else}
	{#if !hasPlays}
		<EmptyState
			title="Trag eure erste Partie ein"
			text="Danach siehst du hier, was ihr am häufigsten spielt und was schon lange im Regal wartet."
		>
			{#snippet picture()}<Poster game={samplePoster('krone')} />{/snippet}
			{#snippet action()}<Button variant="primary" href="/tagebuch/neu">Partie eintragen</Button>{/snippet}
		</EmptyState>
	{/if}
	<div class="lists">
		{#if hasPlays}{@render section('oft', data.oft.length)}{/if}
		{#if data.lange.length}{@render section('lange', data.lange.length)}{/if}
		<!-- „Alle waren auf dem Tisch“ stimmt nur, wenn auch kein Spiel ohne Angabe übrig ist. -->
		{#if data.nie.length || !data.offen.length}{@render section('nie', data.nie.length)}{/if}
		{#if data.offen.length}{@render section('offen', data.offen.length)}{/if}
	</div>
{/if}

{#if open}
	{#key open}
		<LinkedSheet title={titles[open]} back="/statistik">
			{#snippet children()}
				{#if open === 'offen'}{@render pick()}{:else if open}<RankList rows={data[open]} />{/if}
			{/snippet}
		</LinkedSheet>
	{/key}
{/if}

<style>
	.lists {
		display: grid;
		gap: var(--s6);
	}
	section {
		display: grid;
		align-content: start;
		gap: var(--s3);
		min-width: 0;
	}
	section > p {
		color: var(--muted);
	}
	.problem {
		color: var(--danger);
		font-weight: 600;
	}
	@media (min-width: 720px) {
		.lists {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
