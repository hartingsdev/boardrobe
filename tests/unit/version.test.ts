import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
	vi.unstubAllEnvs();
	vi.resetModules();
});

const version = async (value?: string) => {
	vi.stubEnv('APP_VERSION', value);
	return (await import('#lib/server/version.js')).APP_VERSION;
};

it('is the one the image brings along', async () => {
	expect(await version('1.0.1')).toBe('1.0.1');
});

it.each([undefined, '', ' '])('is “development” without an image (%j)', async (value) => {
	expect(await version(value)).toBe('development');
});
