// Ports and addresses of the browser tests, shared by playwright.config.ts and the tests. E2E_PORT_BASE moves all
// of them together, so that several git worktrees can run the tests at the same time. It has to come from the
// environment: every Playwright process evaluates this file again and must get the same result.
// Imported by scripts that run with Node without a build, hence no `#lib` imports.

/** Throws if `base` is not a whole number that leaves room for all ports below 65536. */
export function portsFrom(base: string | undefined) {
	const first = base === undefined || base === '' ? 4173 : Number(base);
	if ((base && !/^\d+$/.test(base)) || first < 1024 || first > 65531) {
		throw new Error(`E2E_PORT_BASE must be a whole number from 1024 to 65531, not “${base}”.`);
	}
	// base + 2 stays free: with the default base it is the test sign-in service of `npm run dev:oidc` (4175).
	return { app: first, oidc: first + 1, ui: first + 3, agentOidc: first + 4 };
}

export const ports = portsFrom(process.env.E2E_PORT_BASE);

const address = (port: number) => `http://127.0.0.1:${port}`;

/** The app under test. */
export const app = address(ports.app);
/** Issuer of the test sign-in service for the web sign-in. */
export const provider = address(ports.oidc);
/** Test page for the general building blocks, see tests/support/ui/. */
export const ui = address(ports.ui);
/** Issuer of the separate client for agents. */
export const agentProvider = address(ports.agentOidc);
