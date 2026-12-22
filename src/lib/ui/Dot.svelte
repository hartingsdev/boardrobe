<!-- A small dot for something that has not been seen yet, in the text colour around it. -->
<script lang="ts">
	interface Props {
		/** What the dot means, for people who cannot see it. */
		label: string;
	}

	let { label }: Props = $props();
</script>

<span role="img" aria-label={label}></span>

<style>
	/* Drawn as a border: unlike a background, it stays when the system sets the colours. */
	span {
		display: block;
		flex: none;
		width: 0;
		height: 0;
		border: 5px solid currentColor;
		border-radius: 50%;
	}
</style>
