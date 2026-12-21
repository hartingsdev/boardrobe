/**
 * Waits until the condition holds, one round of the event loop after the other. Unlike a fixed time or
 * `vi.waitFor` it has no clock of its own: on a slow machine only the limit of the test itself ends it.
 */
export async function until(condition: () => boolean): Promise<void> {
	while (!condition()) await new Promise((resolve) => setImmediate(resolve));
}
