<!--
	The way to add a game, inside the collection: shaped like a game without a poster, and kept quiet,
	because “What shall we play?” is the main action of the games view.
-->
<script lang="ts">
	let { href }: { href: string } = $props();
</script>

<a {href}>
	<span class="picture" aria-hidden="true">
		<span class="mark">?</span>
		<span class="label">add game</span>
	</span>
	<span class="title">Add a new game</span>
	<span class="facts">Title and location are enough</span>
</a>

<style>
	a {
		display: block;
		min-width: 0;
		border-radius: var(--r-image);
		color: inherit;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.picture {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--s1);
		aspect-ratio: 3 / 4;
		margin-bottom: var(--s2);
		border: 2px dashed var(--line-control);
		border-radius: var(--r-image);
		background: var(--surface);
		color: var(--muted);
		transition:
			transform 0.25s,
			scale 0.16s,
			border-color 0.25s;
	}
	.mark {
		font-family: var(--font-display);
		font-weight: var(--display-weight);
		font-size: var(--text-h1-wide);
		line-height: 1;
	}
	.label {
		font-size: var(--text-tiny);
		font-weight: 500;
	}
	.title {
		display: block;
		margin-bottom: 2px;
		font-size: var(--text-strong);
		font-weight: 600;
		line-height: 1.2;
	}
	.facts {
		display: block;
		color: var(--muted);
		font-size: var(--text-small);
		line-height: 1.35;
	}
	@media (prefers-reduced-motion: no-preference) {
		a:active .picture {
			scale: 0.965;
		}
	}
	@media (hover: hover) {
		a:hover .picture {
			transform: translateY(-4px) rotate(-0.8deg);
			border-color: var(--ink);
		}
	}
</style>
