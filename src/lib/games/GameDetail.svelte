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
		capital,
		companyText,
		COMPLEXITY_LABELS,
		dayText,
		editionText,
		expansionFacts,
		minutesText,
		namesText,
		playersText,
		playsText,
		plusText,
		recommendationText,
		resultText,
		startText,
		styleText,
		tableOutcomeText,
		UNKNOWN
	} from '#lib/games/format.js';
	import Poster from '#lib/games/Poster.svelte';
	import Section from '#lib/games/Section.svelte';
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
	/** The three facts everybody asks first, side by side. */
	const basics = $derived<(Fact & { extra?: string })[]>(
		[
			{
				label: 'Players',
				value: playersText(game.minPlayers, game.maxPlayers),
				fields: ['minPlayers', 'maxPlayers'] as Estimable[]
			},
			{
				label: 'Playing time',
				value: minutesText(game.minMinutes, game.maxMinutes),
				fields: ['minMinutes', 'maxMinutes'] as Estimable[]
			},
			{
				label: 'Complexity',
				value: game.complexity ? COMPLEXITY_LABELS[game.complexity] : UNKNOWN,
				extra: game.weight === null ? undefined : `${game.weight} of 5`,
				fields: ['complexity', 'weight'] as Estimable[]
			}
		]
			// With a known recommendation, “unknown” beside it would be misleading.
			.filter(({ label, value }) => label !== 'Players' || value !== UNKNOWN || !recommended.value)
	);
	const recommended = $derived<Fact>({
		label: 'Recommended player count',
		value: capital(recommendationText(game)),
		fields: ['bestPlayers', 'poorPlayers']
	});
	const about = $derived<Fact[]>(
		[
			{ label: 'Categories', value: game.categories.join(', '), fields: ['categories'] as Estimable[] },
			{ label: 'Tags', value: game.tags.join(', '), fields: ['tags'] as Estimable[] },
			{ label: 'How it plays', value: styleText(game), fields: ['mode', 'feel'] as Estimable[] },
			{
				label: 'Getting started',
				value: startText(game),
				fields: ['setupMinutes', 'explainMinutes'] as Estimable[]
			},
			{ label: 'Can explain it', value: namesText(explainers), fields: [] },
			{
				label: 'Age',
				value: game.minAge === null ? '' : `From ${game.minAge}`,
				fields: ['minAge'] as Estimable[]
			},
			{ label: 'Edition', value: editionText(game), fields: ['year'] as Estimable[] },
			{ label: 'BGG rating', value: bggText(game), fields: [] }
		].filter(({ value }) => value)
	);
	const isEstimated = ({ fields }: Fact) => fields.some((field) => game.estimated.includes(field));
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

	const places = $derived(
		game.locationIds.map((id) => locations.find((location) => location.id === id)?.name).filter((name) => name !== undefined)
	);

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
		const name = (field: string) =>
			locations.find(({ id }) => String(id) === input.formData.get(field))?.name;
		const [added, removed] = [name('add'), name('remove')];
		return send(added ? `“${game.title}” is now at ${added}` : `“${game.title}” is no longer at ${removed}`)(input);
	};

	/**
	 * The confirmed button disappears: on to the next one, otherwise to the first action. If it did not work,
	 * it is still there (and was locked while sending): the focus stays with it.
	 */
	const confirm =
		(label: string): SubmitFunction =>
		async (input) => {
			const pressed = input.submitter;
			const finish = await send(`${label}: confirmed.`)(input);
			if (!finish) return;
			return async (response) => {
				await finish(response);
				await tick();
				// Without focus it is the page or the dialog around everything.
				if (!document.activeElement?.contains(root)) return;
				const next = pressed?.isConnected ? pressed : [...root.querySelectorAll<HTMLElement>('.confirm')].find((button) => button.checkVisibility());
				(next ?? root.querySelector<HTMLElement>('a, button'))?.focus();
			};
		};
</script>

{#snippet mark(fact: Fact)}
	{#if isEstimated(fact)}<span aria-hidden="true">*</span><span class="visually-hidden"> (estimated)</span>{/if}
{/snippet}

<!-- One line for all marked facts above it, instead of one for each. -->
{#snippet footnote(facts: Fact[])}
	{@const estimated = facts.filter(isEstimated)}
	{#if estimated.length}
		{@const label = estimated.map((fact) => fact.label).join(', ')}
		<form class="footnote" method="POST" action={action('confirm')} use:enhance={confirm(label)}>
			{#each estimated.flatMap(({ fields }) => fields).filter((field) => game.estimated.includes(field)) as field (field)}
				<input type="hidden" name="field" value={field} />
			{/each}
			<span aria-hidden="true">* estimated</span>
			<button class="confirm" aria-label="Looks right: {label}" disabled={busy}>Looks right</button>
		</form>
	{/if}
{/snippet}

<article>
	<div class="picture"><Poster {game} size="large" alt="Your picture of “{game.title}”" fill /></div>
	<div class="text" bind:this={root}>
		<!-- `lang` is only for the hyphenation rules: titles are often German, Chromium does not hyphenate capitalised
			words in English, and the German rules split English words acceptably. -->
		<h2 id={titleId} class:long lang={long ? 'de' : undefined}>{game.title}</h2>
		{#if game.description}<p>{game.description}</p>{/if}

		{#if game.archivedAt}<p class="archived">In the archive, no longer on the shelf.</p>{/if}
		<div class="main">
			{#if !game.archivedAt}
				<Button variant="primary" href="/diary/new?game={game.id}{query.replace('?', '&')}">Log a play</Button>
			{/if}
			<a class="quiet" href="/games/{game.id}/edit{query}">Edit</a>
		</div>

		<div>
			<dl class="basics">
				{#each basics as fact (fact.label)}
					<div>
						<dt>{fact.label}</dt>
						<dd class="value" class:unknown={fact.value === UNKNOWN}>{fact.value}{@render mark(fact)}</dd>
						{#if fact.extra}<dd class="extra">{fact.extra}</dd>{/if}
					</div>
				{/each}
			</dl>
			{#if recommended.value}<p class="recommended">{recommended.value}{@render mark(recommended)}</p>{/if}
			{@render footnote([...basics, recommended])}
		</div>

		<div class="sections">
			{#if about.length || links.length || game.note}
				<Section name="about" title="About" fact={(game.categories.length ? game.categories : game.tags).join(', ')}>
					{#if about.length || links.length}
						<dl class="about">
							{#each about as fact (fact.label)}
								<div>
									<dt>{fact.label}</dt>
									<dd>{fact.value}{@render mark(fact)}</dd>
								</div>
							{/each}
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
						</dl>
					{/if}
					{@render footnote(about)}
					{#if game.note}<p class="note">{game.note}</p>{/if}
				</Section>
			{/if}

			<Section
				name="expansions"
				title="Expansions"
				fact={game.expansions.length ? String(game.expansions.length) : 'None'}
			>
				{#if game.expansions.length}
					<ul class="expansions" aria-label="Expansions">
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
									<a href="/games/{game.id}/expansions/{expansion.id}{query}" aria-label="Edit: {expansion.name}">
										Edit
									</a>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
				<a class="quiet" href="/games/{game.id}/expansions/new{query}">Add expansion</a>
			</Section>

			{#if plays.length}
				<Section name="plays" title="Plays" fact={played}>
					<p>{played}</p>
					<ul aria-label="Latest plays">
						{#each plays as play (play.id)}
							{@const people = companyText(play)}
							<li>
								<time datetime={play.playedOn}>{dayText(play.playedOn)}</time>
								<span>
									{[play.locationName, people && `with ${people}`, plusText(play)].filter(Boolean).join(', ')}
								</span>
								{#if resultText(play)}<p>{resultText(play)}</p>{/if}
								{#if play.outcome}<p>{tableOutcomeText(play)}</p>{/if}
							</li>
						{/each}
					</ul>
				</Section>
			{:else}
				<Section name="plays" title="Plays" fact={played} />
			{/if}

			{#if !game.archivedAt}
				<Section name="location" title={places.length > 1 ? 'Locations' : 'Location'} fact={places.join(', ')}>
					<form class="chips" method="POST" action={action('move')} use:enhance={move}>
						{#each locations as { id, name } (id)}
							{@const here = game.locationIds.includes(id)}
							<Toggle type="submit" label={name} name={here ? 'remove' : 'add'} value={id} pressed={here} />
						{/each}
					</form>
				</Section>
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
		display: flex;
		align-items: center;
		gap: var(--s5);
	}
	.main > :global(.button) {
		flex: 1;
		min-height: 52px;
	}
	.quiet,
	.links a {
		display: inline-flex;
		align-items: center;
		justify-self: start;
		min-height: var(--tap);
	}
	.basics {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: var(--s3);
	}
	/* The value stands above its name, but is read after it. */
	.basics > div {
		display: flex;
		flex-direction: column;
	}
	dt,
	.extra,
	.unknown,
	li span {
		color: var(--muted);
	}
	.basics dt,
	.recommended,
	.footnote,
	.extra {
		font-size: var(--text-small);
	}
	dd {
		font-weight: 650;
	}
	.basics .value {
		order: -1;
		font-size: var(--text-strong);
		line-height: 1.25;
	}
	.basics .extra,
	.basics .unknown {
		font-weight: 400;
	}
	.recommended {
		margin-top: var(--s3);
	}
	.about > div {
		display: grid;
		grid-template-columns: 108px minmax(0, 1fr);
		gap: var(--s3);
		padding: 5px 0;
	}
	.about .links {
		margin-block: calc((1.45em - var(--tap)) / 2);
	}
	.footnote {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--s3);
		color: var(--muted);
	}
	.confirm {
		min-height: var(--tap);
		padding: 0;
		border: 0;
		background: none;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.sections {
		border-bottom: 1px solid var(--line);
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--s4);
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

	@media (min-width: 720px) {
		article {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.picture {
			position: sticky;
			top: var(--bar-height);
			height: calc(100dvh - var(--bar-height));
		}
		.text {
			padding: 28px 36px 48px;
		}
		h2 {
			font-size: clamp(2.125rem, 4.5vw, 3.75rem);
		}
	}
	@media (min-width: 1100px) {
		.text {
			max-width: 680px;
			padding: 36px 64px 48px;
		}
		.main > :global(.button) {
			flex: none;
			padding-inline: 36px;
		}
	}
</style>
