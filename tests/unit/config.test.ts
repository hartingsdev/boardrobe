import { describe, expect, it } from 'vitest';
import { allowsInsecureRequests, loadConfig } from '#lib/server/config.js';

const valid = {
	ORIGIN: 'https://games.example.org',
	DATA_DIR: '/data',
	OIDC_ISSUER: 'https://id.example.org/oidc/games/',
	OIDC_CLIENT_ID: 'client-1',
	OIDC_CLIENT_SECRET: 'secret',
	SESSION_SECRET: 'x'.repeat(32),
	BACKUP_DIR: '/backup'
};

describe('loadConfig', () => {
	it('throws for an empty environment and names all missing variables', () => {
		expect(() => loadConfig({})).toThrow(/ORIGIN/);
		expect(() => loadConfig({})).toThrow(/OIDC_ISSUER/);
		expect(() => loadConfig({})).toThrow(/SESSION_SECRET/);
		for (const name of Object.keys(valid)) {
			expect(() => loadConfig({})).toThrow(name);
		}
	});

	it('treats empty values and values of nothing but whitespace as missing', () => {
		expect(() => loadConfig({ ...valid, OIDC_CLIENT_ID: '   ', DATA_DIR: '' })).toThrow(
			/OIDC_CLIENT_ID.*DATA_DIR|DATA_DIR.*OIDC_CLIENT_ID/
		);
	});

	it('provides default values for the optional variables', () => {
		const config = loadConfig(valid);
		expect(config.origin).toEqual(new URL('https://games.example.org'));
		expect(config.oidcIssuer).toEqual(new URL('https://id.example.org/oidc/games/'));
		expect(config.oidcClientId).toBe('client-1');
		expect(config.oidcClientSecret).toBe('secret');
		expect(config.dataDir).toBe('/data');
		expect(config.backupDir).toBe('/backup');
		expect(config.mcpAudiences).toEqual(['client-1', 'https://games.example.org/mcp']);
		expect(config.mcpClient).toBeNull();
		expect(config.acceptsWebClientTokens).toBe(true);
	});

	describe('with a separate client for AI programs', () => {
		const separate = {
			...valid,
			MCP_OIDC_ISSUER: 'https://id.example.org/oidc/games-ai/',
			MCP_OIDC_CLIENT_ID: 'client-ai'
		};

		it('reads issuer and client id and no longer accepts the web client', () => {
			const config = loadConfig(separate);
			expect(config.mcpClient).toEqual({
				issuer: new URL('https://id.example.org/oidc/games-ai/'),
				issuerText: 'https://id.example.org/oidc/games-ai/',
				clientId: 'client-ai',
				audiences: ['client-ai', 'https://games.example.org/mcp']
			});
			expect(config.acceptsWebClientTokens).toBe(false);
		});

		it('accepts the web client as well only with MCP_ACCEPT_WEB_CLIENT=true', () => {
			const accepts = (value: string) =>
				loadConfig({ ...separate, MCP_ACCEPT_WEB_CLIENT: value }).acceptsWebClientTokens;
			expect(accepts('true')).toBe(true);
			expect(accepts('false')).toBe(false);
			expect(accepts('')).toBe(false);
			expect(() => accepts('yes')).toThrow(/MCP_ACCEPT_WEB_CLIENT/);
		});

		it('demands issuer and client id together', () => {
			for (const name of ['MCP_OIDC_ISSUER', 'MCP_OIDC_CLIENT_ID']) {
				expect(() => loadConfig({ ...separate, [name]: ' ' })).toThrow(/belong together/);
			}
		});

		it('rejects the issuer of the web sign-in, http and anything that is no address', () => {
			for (const issuer of [valid.OIDC_ISSUER, 'http://id.example.org/ai/', 'id.example.org']) {
				expect(() => loadConfig({ ...separate, MCP_OIDC_ISSUER: issuer })).toThrow(/MCP_OIDC_ISSUER/);
			}
		});
	});

	it('knows only these settings', () => {
		expect(Object.keys(loadConfig(valid)).sort()).toEqual(
			[
				'backupDir',
				'acceptsWebClientTokens',
				'dataDir',
				'mcpAudiences',
				'mcpClient',
				'oidcClientId',
				'oidcClientSecret',
				'oidcIssuer',
				'oidcIssuerText',
				'origin',
				'sessionSecret'
			].sort()
		);
	});

	it('reads MCP_AUDIENCES separated by commas and without whitespace', () => {
		const config = loadConfig({ ...valid, MCP_AUDIENCES: ' a , b,,c ' });
		expect(config.mcpAudiences).toEqual(['a', 'b', 'c']);
	});

	it('takes the client id and the address of the MCP access as audiences if MCP_AUDIENCES is empty', () => {
		const expected = ['client-1', 'https://games.example.org/mcp'];
		expect(loadConfig({ ...valid, MCP_AUDIENCES: ' , ' }).mcpAudiences).toEqual(expected);
		expect(loadConfig({ ...valid, MCP_AUDIENCES: undefined }).mcpAudiences).toEqual(expected);
	});

	it('builds the address of the MCP access from ORIGIN, like the protected resource', () => {
		for (const origin of ['https://games.example.org/', 'https://games.example.org:8443/path?x=1']) {
			const config = loadConfig({ ...valid, ORIGIN: origin });
			expect(config.mcpAudiences).toEqual(['client-1', new URL('/mcp', origin).href]);
		}
		expect(loadConfig({ ...valid, ORIGIN: 'http://localhost:5173' }).mcpAudiences[1]).toBe(
			'http://localhost:5173/mcp'
		);
	});

	it('replaces the default audiences completely as soon as MCP_AUDIENCES is set', () => {
		expect(loadConfig({ ...valid, MCP_AUDIENCES: 'only-this-one' }).mcpAudiences).toEqual([
			'only-this-one'
		]);
	});

	it('keeps the issuer the way it is written in OIDC_ISSUER', () => {
		const config = loadConfig({ ...valid, OIDC_ISSUER: ' https://id.example.org ' });
		expect(config.oidcIssuer.href).toBe('https://id.example.org/');
		expect(config.oidcIssuerText).toBe('https://id.example.org');
		expect(loadConfig(valid).oidcIssuerText).toBe('https://id.example.org/oidc/games/');
	});

	it('demands a session secret with at least 32 characters and does not reveal it', () => {
		const short = 'short-and-secret';
		let message = '';
		try {
			loadConfig({ ...valid, SESSION_SECRET: short });
		} catch (error) {
			message = (error as Error).message;
		}
		expect(message).toMatch(/SESSION_SECRET/);
		expect(message).toMatch(/32/);
		expect(message).not.toContain(short);
		expect(() => loadConfig({ ...valid, SESSION_SECRET: 'x'.repeat(31) })).toThrow(/SESSION_SECRET/);
	});

	it('rejects the placeholder from the instructions as a session secret, even if it is long enough', () => {
		const placeholder = '<output of: openssl rand -base64 48>';
		expect(placeholder.length).toBeGreaterThanOrEqual(32);
		for (const SESSION_SECRET of [placeholder, ` ${placeholder}`]) {
			expect(() => loadConfig({ ...valid, SESSION_SECRET })).toThrow(/SESSION_SECRET.*placeholder/);
			expect(() => loadConfig({ ...valid, SESSION_SECRET })).not.toThrow(/openssl/);
		}
		// Only at the beginning: Base64 never contains the character, a secret of one’s own choice might.
		expect(loadConfig({ ...valid, SESSION_SECRET: `${'x'.repeat(32)}<` }).sessionSecret).toHaveLength(33);
	});

	it('rejects addresses that are not http(s) addresses', () => {
		expect(() => loadConfig({ ...valid, ORIGIN: 'games.example.org' })).toThrow(/ORIGIN/);
		expect(() => loadConfig({ ...valid, OIDC_ISSUER: 'ftp://id.example.org' })).toThrow(
			/OIDC_ISSUER/
		);
	});

	it('allows an http issuer only on localhost and 127.0.0.1', () => {
		for (const issuer of ['http://localhost:4174', 'http://127.0.0.1:4174', 'https://id.example.org']) {
			expect(loadConfig({ ...valid, OIDC_ISSUER: issuer }).oidcIssuer.href).toBe(
				new URL(issuer).href
			);
		}
		for (const issuer of [
			'http://id.example.org',
			'http://id.example.org:8080/oidc/games/',
			'http://localhost.example.org',
			'http://127.0.0.1.example.org',
			'http://10.0.0.5',
			'http://[::1]:4174'
		]) {
			expect(() => loadConfig({ ...valid, OIDC_ISSUER: issuer })).toThrow(/OIDC_ISSUER.*https/);
		}
	});

	it('does not give the address of the rejected http issuer', () => {
		const issuer = 'http://secret-host.example.org/path';
		expect(() => loadConfig({ ...valid, OIDC_ISSUER: issuer })).toThrow(/OIDC_ISSUER/);
		expect(() => loadConfig({ ...valid, OIDC_ISSUER: issuer })).not.toThrow(/secret-host/);
	});

	it('allows http for ORIGIN, too', () => {
		expect(loadConfig({ ...valid, ORIGIN: 'http://games.example.org' }).origin.protocol).toBe(
			'http:'
		);
	});
});

describe('allowsInsecureRequests', () => {
	it('allows http only for localhost and 127.0.0.1', () => {
		expect(allowsInsecureRequests(new URL('http://localhost:4174'))).toBe(true);
		expect(allowsInsecureRequests(new URL('http://127.0.0.1:4174'))).toBe(true);
		expect(allowsInsecureRequests(new URL('http://id.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('http://localhost.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('http://127.0.0.1.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('http://10.0.0.5'))).toBe(false);
	});

	it('needs nothing for https', () => {
		expect(allowsInsecureRequests(new URL('https://id.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('https://localhost'))).toBe(false);
	});
});
