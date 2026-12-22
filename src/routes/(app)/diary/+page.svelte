<script lang="ts">
	import { useTexts } from '#lib/texts/context.js';
	import { appName } from '../../nav.js';

	const t = useTexts();
</script>

<svelte:head><title>{t.common.pageTitle({ page: t.diary.title, app: appName })}</title></svelte:head>
