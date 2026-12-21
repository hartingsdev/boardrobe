<!-- How long a key should work: a template or a day of one's own. Fields `lifetime` and `until` of the form around it. -->
<script lang="ts">
	import { dayText } from '#lib/shared/dates.js';
	import type { Sender } from '#lib/games/sender.svelte.js';
	import { lastDay, LIFETIME_LABELS, LIFETIMES, type Lifetime } from '#lib/shared/key-life.js';
	import Field from '#lib/ui/Field.svelte';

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
	label="How long should it work?"
	hint={last ? `Until ${dayText(last)}.` : lifetime === 'none' ? 'Until you revoke it.' : undefined}
	error={sender.at('lifetime')}
>
	{#snippet children(control)}
		<select name="lifetime" bind:value={lifetime} {...control}>
			{#each LIFETIMES as value (value)}<option {value}>{LIFETIME_LABELS[value]}</option>{/each}
		</select>
	{/snippet}
</Field>
{#if lifetime === 'custom'}
	<Field label="Last day" hint="It works until the end of this day." error={sender.at('until')}>
		{#snippet children(control)}
			<input type="date" name="until" min={today} required bind:value={until} {...control} />
		{/snippet}
	</Field>
{/if}
