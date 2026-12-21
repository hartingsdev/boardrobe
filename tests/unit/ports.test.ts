import { describe, expect, it } from 'vitest';
import { portsFrom } from '../support/ports';

describe('ports of the browser tests', () => {
	it('are 4173, 4174, 4176 and 4177 without E2E_PORT_BASE', () => {
		const usual = { app: 4173, oidc: 4174, ui: 4176, agentOidc: 4177 };
		expect(portsFrom(undefined)).toEqual(usual);
		expect(portsFrom('')).toEqual(usual);
	});

	it('all move with the base', () => {
		expect(portsFrom('4273')).toEqual({ app: 4273, oidc: 4274, ui: 4276, agentOidc: 4277 });
		expect(portsFrom('1024').app).toBe(1024);
		expect(portsFrom('65531').agentOidc).toBe(65535);
	});

	it.each(['abc', '4273.5', '-1', ' 4273', '0x1000', '1e4', '0', '1023', '65532'])('rejects “%s”', (base) => {
		expect(() => portsFrom(base)).toThrow(/E2E_PORT_BASE must be a whole number/);
	});
});
