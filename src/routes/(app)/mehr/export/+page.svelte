<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import SubPage from '../SubPage.svelte';
</script>

<SubPage title="Daten exportieren">
	<p>
		Die Datei enthält deine Standorte, Mitspieler, Spiele samt Archiv und alle Partien im Format JSON. Schlüssel
		sind nicht dabei, und von eigenen Bildern steht nur drin, welche Spiele eines haben.
	</p>
	<div><Button variant="primary" href="/mehr/export/datei" download>Datei herunterladen</Button></div>
</SubPage>
