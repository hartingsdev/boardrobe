<!--
	A game as a full page: the poster at the top, from 720 px on the left, with facts, latest plays and actions. The
	forms go to the actions of the page /games/<id>. The colours of the poster are set by whoever embeds it
	(`posterStyle`).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { SubmitFunction } from '$app/forms';
	import {
		bggText,
		CATEGORY_LABELS,
		complexityText,
		dayText,
		editionText,
		expansionFacts,
		minutesText,
		namesText,
		peopleText,
		playsText,
		plusText,
		startText,
		styleText,
		UNKNOWN
	} from '#lib/games/format.js';
	import Poster from '#lib/games/Poster.svelte';
	import { handleProblem } from '#lib/games/submit.js';
	import type { Estimable, Game, Play } from '#lib/games/types.js';
	import Button from '#lib/ui/Button.svelte';
	import { showToast } from '#lib/ui/Toast.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';

	interface Props {
		game: Game;
		rank: { rank: number; of: number; count: number } | null;
		/** The latest plays, newest first. */
		plays: Play[];
		/** Names of the players who can explain the rules. */
		explainers: string[];
		locations: { id: number; name: string }[];
		/** Filters of the list as a suffix for addresses, with `?`, or empty. */
		query: string;
		/** Id of the heading. */
		titleId: string;
	}

	let { game, rank, plays, explainers, locations, query, titleId }: Props = $props();

	interface Fact {
		label: string;
		value: string;
		fields: Estimable[];
	}
	const more = $derived<Fact[]>([
		{
			label: 'Categories',
			value: game.categories.map((category) => CATEGORY_LABELS[category]).join(', '),
			fields: ['categories']
		},
		{ label: 'How it plays', value: styleText(game), fields: ['mode', 'feel'] },
		{ label: 'Getting started', value: startText(game), fields: ['setupMinutes', 'explainMinutes'] },
		{ label: 'Age', value: game.minAge === null ? '' : `From ${game.minAge}`, fields: ['minAge'] },
		{ label: 'Edition', value: editionText(game), fields: ['year'] },
		{ label: 'BGG rating', value: bggText(game), fields: [] }
	]);
	/** The first four are always there, even unknown; the others only if something is known. */
	const facts = $derived<Fact[]>([
		{
			label: 'Players',
			value: peopleText(game),
			fields: ['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers']
		},
		{
			label: 'Playing time',
			value: minutesText(game.minMinutes, game.maxMinutes),
			fields: ['minMinutes', 'maxMinutes']
		},
		{
			label: 'Complexity',
			value: complexityText(game),
			fields: ['complexity', 'weight']
		},
		{ label: 'Tags', value: game.tags.join(', ') || UNKNOWN, fields: ['tags'] },
		...more.filter(({ value }) => value)
	]);
	const links = $derived(
		[
			{ label: 'BoardGameGeek', href: game.bggUrl },
			{ label: 'Rules', href: game.rulesUrl }
		].filter(({ href }) => href)
	);
	const played = $derived(
		rank
			? `${playsText(rank.count)}, rank ${rank.rank} of ${rank.of}`
			: game.playedBefore === false
				? 'Never'
				: game.playedBefore
					? 'Before the app, no play logged yet'
					: 'No play logged yet'
	);

	/** The title has a word that may be too long for one line. */
	const long = $derived(/\p{L}{14}/u.test(game.title));

	/** Number of the game for which the confirmation of the deletion is open. */
	let asking = $state<number | null>(null);
	let busy = $state(false);
	let root: HTMLElement;

	const action = (name: string) => `/games/${game.id}?/${name}${query.replace('?', '&')}`;

	/** Submits in the background and reports the result; `done` only after success. */
	const send =
		(done: string): SubmitFunction =>
		({ cancel }) => {
			if (busy) return cancel();
			busy = true;
			return async ({ result, update }) => {
				try {
					if (result.type === 'failure') {
						showToast(result.data?.message ?? 'That didn’t work.');
					} else if (result.type === 'error') {
						const message = handleProblem(result, 'That didn’t work. Try again.');
						if (message) showToast(message);
					} else {
						// The game is gone: Back should no longer lead there.
						if (result.type === 'redirect') {
							await goto(result.location, { replace: true, refreshAll: true, reset: false });
						} else await update();
						// Afterwards, so that the page now visible reads it out.
						showToast(done);
					}
				} finally {
					busy = false;
				}
			};
		};

	const move: SubmitFunction = (input) => {
		const target = locations.find(({ id }) => String(id) === input.formData.get('locationId'));
		if (!target || target.id === game.locationId) return input.cancel();
		return send(`“${game.title}” moved to ${target.name}`)(input);
	};

	/**
	 * The confirmed button disappears: on to the next one, otherwise to the first action. If it did not work,
	 * it is still there (and was locked while sending): the focus stays with it.
	 */
	const confirm =
		(label: string): SubmitFunction =>
		async (input) => {
			const pressed = input.submitter;
			const finish = await send(`${label}: now counts as your own entry.`)(input);
			if (!finish) return;
			return async (response) => {
				await finish(response);
				await tick();
				// Without focus it is the page or the dialog around everything.
				if (!document.activeElement?.contains(root)) return;
				const next = pressed?.isConnected ? pressed : root.querySelector<HTMLElement>('.confirm');
				(next ?? root.querySelector<HTMLElement>('a, button'))?.focus();
			};
		};

	async function keep() {
		asking = null;
		await tick();
		root.querySelector<HTMLElement>('.actions button')?.focus();
	}

	const focus = (node: HTMLElement) => node.querySelector('button')?.focus();
</script>

<article>
	<div class="picture"><Poster {game} size="large" alt="Your picture of “{game.title}”" fill /></div>
	<div class="text" bind:this={root}>
		<!-- `lang` is only for the hyphenation rules: titles are often German, Chromium does not hyphenate capitalised
			words in English, and the German rules split English words acceptably. -->
		<h2 id={titleId} class:long lang={long ? 'de' : undefined}>{game.title}</h2>
		{#if game.description}<p>{game.description}</p>{/if}

		{#if game.archivedAt}
			<p class="archived">In the archive, no longer on the shelf.</p>
		{:else}
			<div class="main">
				<Button variant="primary" href="/diary/new?game={game.id}{query.replace('?', '&')}">Log a play</Button>
			</div>
		{/if}

		<dl>
			{#each facts as { label, value, fields } (label)}
				{@const estimated = fields.filter((field) => game.estimated.includes(field))}
				<div>
					<dt>{label}</dt>
					<dd>
						<span class:unknown={value === UNKNOWN}>{value}</span>
						{#if estimated.length}
							<div class="origin">
								<small>estimated</small>
								<form method="POST" action={action('confirm')} use:enhance={confirm(label)}>
									{#each estimated as field (field)}<input type="hidden" name="field" value={field} />{/each}
									<button class="confirm" aria-label="Looks right: {label}" disabled={busy}>Looks right</button>
								</form>
							</div>
						{/if}
					</dd>
				</div>
			{/each}
			{#if explainers.length}
				<div>
					<dt>Explained by</dt>
					<dd>{namesText(explainers)}</dd>
				</div>
			{/if}
			{#if links.length}
				<div>
					<dt>Links</dt>
					<dd class="links">
						{#each links as { label, href } (label)}
							<a {href} target="_blank" rel="noopener noreferrer">{label}</a>
						{/each}
					</dd>
				</div>
			{/if}
			<div>
				<dt>Played</dt>
				<dd>{played}</dd>
			</div>
		</dl>
		{#if game.note}<p class="note">{game.note}</p>{/if}

		<section>
			<h3 id="expansions-{game.id}">Expansions</h3>
			{#if game.expansions.length}
				<ul class="expansions" aria-labelledby="expansions-{game.id}">
					{#each game.expansions as expansion (expansion.id)}
						{@const facts = expansionFacts(expansion)}
						<li>
							<div>
								<b>{expansion.name}</b>
								{#if facts}<span>{facts}</span>{/if}
							</div>
							<div class="links">
								{#if expansion.rulesUrl}
									<a
										href={expansion.rulesUrl}
										target="_blank"
										rel="noopener noreferrer"
										aria-label="Rules: {expansion.name}">Rules</a
									>
								{/if}
								<a href="/games/{game.id}/expansions/{expansion.id}{query}" aria-label="Edit: {expansion.name}">Edit</a>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
			<a class="add" href="/games/{game.id}/expansions/new{query}">Add expansion</a>
		</section>

		{#if !game.archivedAt}
			<section>
				<h3>Location</h3>
				<form class="chips" method="POST" action={action('move')} use:enhance={move}>
					{#each locations as { id, name } (id)}
						<Toggle type="submit" label={name} name="locationId" value={id} pressed={game.locationId === id} />
					{/each}
				</form>
			</section>
		{/if}

		{#if plays.length}
			<section>
				<h3 id="plays-{game.id}">Latest plays</h3>
				<ul aria-labelledby="plays-{game.id}">
					{#each plays as play (play.id)}
						{@const place = play.locationName ?? ''}
						{@const people = play.players.map(({ name }) => name).join(', ')}
						<li>
							<time datetime={play.playedOn}>{dayText(play.playedOn)}</time>
							<span>{[place, people && `with ${people}`, plusText(play)].filter(Boolean).join(', ')}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<div class="actions">
			{#if asking === game.id}
				<p>Delete “{game.title}” for good?</p>
				<div class="chips" {@attach focus}>
					<Button onclick={keep}>Cancel</Button>
					<form
						method="POST"
						action={action('delete')}
						use:enhance={send(`“${game.title}” has been deleted.`)}
					>
						<Button type="submit" variant="danger" disabled={busy}>Yes, delete</Button>
					</form>
				</div>
			{:else}
				<div class="chips">
					<Button href="/games/{game.id}/edit{query}">Edit</Button>
					{#if !rank}
						<Button variant="danger" onclick={() => (asking = game.id)}>Delete</Button>
					{:else if !game.archivedAt}
						<form
							method="POST"
							action={action('archive')}
							use:enhance={send(`“${game.title}” is now in the archive.`)}
						>
							<Button type="submit" disabled={busy}>Archive</Button>
						</form>
					{/if}
				</div>
			{/if}
		</div>
	</div>
</article>

<style>
	.picture {
		height: min(112vw, 62dvh);
	}
	.text {
		display: grid;
		gap: var(--s5);
		align-content: start;
		min-width: 0;
		max-width: 620px;
		padding: 22px 20px calc(36px + env(safe-area-inset-bottom));
		overflow-wrap: anywhere;
	}
	h2 {
		margin-bottom: calc(-1 * var(--s1));
		font-size: clamp(1.875rem, 11vw - 6px, 2.875rem);
		line-height: 1.02;
	}
	/* Only words that otherwise do not fit in one line; ordinary ones move to the next line whole. */
	.long {
		hyphens: auto;
		hyphenate-limit-chars: 14 4 4;
	}
	.main {
		display: grid;
	}
	.main > :global(.button) {
		min-height: 52px;
	}
	h3 {
		margin-bottom: var(--s2);
	}
	dl > div {
		display: grid;
		grid-template-columns: 108px minmax(0, 1fr);
		gap: var(--s3);
		padding: 9px 0;
		border-bottom: 1px solid var(--line);
	}
	dt,
	small,
	.unknown,
	li span {
		color: var(--muted);
	}
	dd {
		font-weight: 650;
	}
	.origin {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--s3);
	}
	small {
		font-size: var(--text-small);
		font-weight: 400;
	}
	.unknown {
		font-weight: 400;
	}
	.confirm {
		min-height: var(--tap);
		padding: 0;
		border: 0;
		background: none;
		font-weight: 500;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--s4);
	}
	.links a,
	.add {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap);
	}
	.archived {
		font-weight: 650;
	}
	.note {
		white-space: pre-line;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	ul {
		padding: 0;
		list-style: none;
	}
	li {
		padding: 3px 0;
	}
	time {
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.expansions li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.expansions b,
	.expansions span {
		display: block;
	}
	.actions {
		display: grid;
		gap: var(--s2);
	}

	@media (min-width: 720px) {
		article {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.picture {
			position: sticky;
			top: 0;
			height: 100dvh;
		}
		.text {
			padding: 72px 36px 48px;
		}
		h2 {
			font-size: clamp(2.125rem, 4.5vw, 3.75rem);
		}
	}
	@media (min-width: 1100px) {
		.text {
			max-width: 680px;
			padding: 80px 64px 48px;
		}
		.main {
			justify-items: start;
		}
		.main > :global(.button) {
			padding-inline: 36px;
		}
	}
</style>
