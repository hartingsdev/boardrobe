<!-- How long a key should work: a template or a day of one's own. Fields `lifetime` and `until` of the form around it. -->
<script lang="ts">
	import type { Sender } from '#lib/games/sender.svelte.js';
	import { lastDay, LIFETIMES, type Lifetime } from '#lib/shared/key-life.js';
	import { useTexts } from '#lib/texts/context.js';
	import Field from '#lib/ui/Field.svelte';

	const t = useTexts();

	interface Props {
		lifetime: Lifetime;
		until: string;
		/** Today's calendar day. */
		today: string;
		sender: Sender;
	}

	let { lifetime = $bindable(), until = $bindable(), today, sender }: Props = $props();

	const last = $derived(lifetime === 'custom' ? null : lastDay(lifetime, today));
</script>

<Field
	label={t.access.lifetime}
	hint={last ? t.access.untilDay(last) : lifetime === 'none' ? t.access.untilRevoked : undefined}
	error={sender.at('lifetime')}
>
	{#snippet children(control)}
		<select name="lifetime" bind:value={lifetime} {...control}>
			{#each LIFETIMES as value (value)}<option {value}>{t.access.lifetimes[value]}</option>{/each}
		</select>
	{/snippet}
</Field>
{#if lifetime === 'custom'}
	<Field label={t.access.lastDay} hint={t.access.lastDayHint} error={sender.at('until')}>
		{#snippet children(control)}
			<input type="date" name="until" min={today} required bind:value={until} {...control} />
		{/snippet}
	</Field>
{/if}
