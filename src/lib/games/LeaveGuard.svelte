<!--
	Asks before entries are lost, whichever way somebody leaves the page: with a link, the arrow, the browser's Back, or by
	closing the tab, where only the browser itself can ask. What the app does by itself passes: `goto` after saving,
	and `leaveFor`. For a way of its own, such as closing a sheet, a component calls `ask`.

	Entries that are being sent are saved wherever somebody goes within the app, and if not, `reportUnsaved` says so. Only
	closing the tab could stop them.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { firstToAsk, isWantedAnew, takeAnew, wantAnew } from '#lib/games/anew.js';
	import { isLeavingIntended } from '#lib/games/leaving.js';
	import { askedFor } from '#lib/games/offline.js';
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';

	const t = useTexts();

	interface Props {
		/** Leaving would lose something. */
		unsaved: boolean;
		/** Everything that is unsaved is being sent right now. */
		onItsWay?: () => boolean;
		/** Asks only before a message link sets this page up anew, see anew.ts; leaving it passes. */
		onlyAnew?: boolean;
		/** Without these four it asks about entries. */
		title?: string;
		text?: string;
		stay?: string;
		leave?: string;
		/** Runs once they have decided to stay and the question is gone. */
		onstay?: () => void;
	}

	let {
		unsaved,
		onItsWay = () => false,
		onlyAnew = false,
		title = t.common.discardTitle,
		text,
		stay = t.common.keepEditing,
		leave = t.common.discard,
		onstay
	}: Props = $props();

	let asking = $state(false);
	let proceed: () => void = () => {};
	/** Has been asked and answered; counts until the next page is there. */
	let passing = false;

	/** Asks; `then` runs if the entries may go, and may leave the page. */
	export async function ask(then: () => void) {
		proceed = then;
		// Open anew in case the question is already open: the sheet it is about may lie on top of it by now.
		asking = false;
		await tick();
		asking = true;
	}

	/** Takes the question back, for when there is nothing left to lose; says whether it was open. */
	export function close(): boolean {
		const open = asking;
		asking = false;
		return open;
	}

	async function keep() {
		asking = false;
		// Only now has the focus gone back to where it was.
		await tick();
		onstay?.();
	}

	function discard() {
		asking = false;
		passing = true;
		proceed();
	}

	beforeNavigate((navigation) => {
		if (!unsaved || passing || navigation.type === 'goto') return;
		if (navigation.type === 'leave') {
			if (!isLeavingIntended()) navigation.cancel();
			return;
		}
		const { from, to } = navigation;
		if (!to) return;
		const url = to.url.pathname + to.url.search;
		const here = !!from && from.url.pathname + from.url.search === url;
		// A message link to this page, maybe with another query, sets it up anew: what was entered since would be gone.
		const anew = isWantedAnew(url);
		if (here && !anew) return;
		if (onlyAnew && !(anew && from?.url.pathname === to.url.pathname)) return;
		// `willUnload`: loading another document could stop it.
		if (onItsWay() && !navigation.willUnload) return;
		if (!firstToAsk(navigation)) return;
		navigation.cancel();
		// Not wanted any more, unless they decide to go on.
		if (anew) takeAnew(url);
		const { href } = to.url;
		const steps = navigation.type === 'popstate' ? navigation.delta : 0;
		const link = navigation.type === 'link';
		void ask(() => {
			if (anew) wantAnew(url);
			if (steps) history.go(steps);
			else if (navigation.willUnload) location.assign(href);
			else {
				if (link) askedFor(href);
				void goto(href, { replace: here });
			}
		});
	});
	afterNavigate(() => void (passing = false));
</script>

<Sheet bind:open={() => asking, (open) => (open ? (asking = true) : void keep())} {title}>
	{#if text}<p>{text}</p>{/if}
	<div class="choice">
		<Button autofocus onclick={keep}>{stay}</Button>
		<Button variant="danger" onclick={discard}>{leave}</Button>
	</div>
</Sheet>

<style>
	p {
		margin-bottom: var(--s4);
	}
	.choice {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
</style>
