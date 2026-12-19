<script lang="ts">
	import NamedList from '../NamedList.svelte';
	import SubPage from '../SubPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<SubPage title="Mitspieler">
	<p>Wer mit am Tisch sitzt. Neue Namen kannst du auch direkt beim Eintragen einer Partie anlegen.</p>
	<NamedList
		items={data.players}
		noun="Mitspieler"
		empty={{
			title: 'Noch niemand eingetragen',
			text: 'Wer hier steht, lässt sich bei jeder Partie mit einem Tipp auswählen.',
			motif: 'agenten'
		}}
	/>
</SubPage>
