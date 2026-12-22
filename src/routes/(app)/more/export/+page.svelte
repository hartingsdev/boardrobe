<script lang="ts">
	import { useTexts } from '#lib/texts/context.js';
	import Button from '#lib/ui/Button.svelte';
	import SubPage from '../SubPage.svelte';

	const t = useTexts();
</script>

<SubPage title={t.exporting.title}>
	<p>
		{t.exporting.text}
	</p>
	<div><Button variant="primary" href="/more/export/file" download>{t.exporting.download}</Button></div>
</SubPage>
