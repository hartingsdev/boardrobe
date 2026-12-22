<!-- The mark behind the name of a field; only the drafts for the required fields show one. -->
<script module>
	const { point, variant, lang } = window.DRAFT;
	const on = point === 'marks';
	const NEEDED = lang === 'de' ? '(Pflichtfeld)' : '(required)';
</script>
<script>
	let { need = false } = $props();
	const text = $derived(!on ? '' : variant === 'A' && need ? NEEDED : variant === 'B' && !need ? '(optional)' : variant === 'C' && need ? '*' : '');
</script>
{#if text}{' '}<span class="field-mark" class:star={text === '*'}>{text}</span>{/if}
