<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import SubPage from '../SubPage.svelte';
</script>

<SubPage title="Save a copy">
	<p>
		One file with everything you entered: places, people, games including those put away, and all plays. It is in JSON
		format, so other programs can read it. Your keys are not in it, and for your own pictures it only says which games
		have one.
	</p>
	<div><Button variant="primary" href="/more/export/file" download>Download file</Button></div>
</SubPage>
