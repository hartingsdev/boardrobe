<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import SubPage from '../SubPage.svelte';
</script>

<SubPage title="Daten exportieren">
	<p>
		Die Datei enthält deine Standorte, Mitspieler, Spiele samt Archiv und alle Partien im Format JSON. Schlüssel
		und Werte von BoardGameGeek sind nicht dabei.
	</p>
	<div><Button variant="primary" href="/mehr/export/datei" download>Datei herunterladen</Button></div>
</SubPage>
