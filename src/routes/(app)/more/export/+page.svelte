<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import SubPage from '../SubPage.svelte';
</script>

<SubPage title="Export data">
	<p>
		The file contains your locations, players, games including the archive and all plays in JSON format. Keys are
		not included, and for your own pictures it only says which games have one.
	</p>
	<div><Button variant="primary" href="/more/export/file" download>Download file</Button></div>
</SubPage>
