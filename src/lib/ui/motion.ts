// Small motions that need JavaScript. Whoever has asked the system for less motion gets none of them.

/** The name under which the browser connects the two pictures; the durations are in base.css. */
const PICTURE = 'picture';

let morphing = false;
/** Is a picture growing right now? Then nothing else should move in. */
export const isMorphing = () => morphing;

export const wantsMotion = () =>
	typeof document !== 'undefined' && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A short answer to a tap, for something that has just been chosen. */
export function pop(element: Element): void {
	if (!wantsMotion()) return;
	element.animate([{ scale: 1 }, { scale: 1.07, offset: 0.4 }, { scale: 1 }], {
		duration: 220,
		easing: 'cubic-bezier(0.3, 0, 0.4, 1)'
	});
}

/**
 * Changes the page with `change` and lets the picture from before grow into the one from afterwards. Resolves as
 * soon as the change is done, not only after the motion. Without support in the browser the page simply changes.
 *
 * `from` and `to` look up the pictures, each at its own time. If one is missing, the page only fades over.
 */
export async function morph(
	from: () => HTMLElement | null,
	change: () => void | Promise<void>,
	to: () => HTMLElement | null
): Promise<void> {
	if (!wantsMotion() || !('startViewTransition' in document)) return change();
	const before = from();
	before?.style.setProperty('view-transition-name', PICTURE);
	let after: HTMLElement | null = null;
	morphing = true;
	const transition = document.startViewTransition(async () => {
		// The name may exist only once at any time.
		before?.style.removeProperty('view-transition-name');
		await change();
		after = to();
		after?.style.setProperty('view-transition-name', PICTURE);
		morphing = false;
	});
	// Another change or a hidden window ends the motion early; the change itself happens all the same.
	transition.ready.catch(() => {});
	void transition.finished.catch(() => {}).then(() => {
		before?.style.removeProperty('view-transition-name');
		after?.style.removeProperty('view-transition-name');
	});
	await transition.updateCallbackDone;
}
