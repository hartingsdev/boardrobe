import { describe, expect, it } from 'vitest';
import { allowsInsecureRequests, loadConfig } from '#lib/server/config.js';

const valid = {
	ORIGIN: 'https://spiele.example.org',
	DATA_DIR: '/data',
	OIDC_ISSUER: 'https://id.example.org/oidc/spiele/',
	OIDC_CLIENT_ID: 'client-1',
	OIDC_CLIENT_SECRET: 'geheim',
	SESSION_SECRET: 'x'.repeat(32),
	BACKUP_DIR: '/backup'
};

describe('loadConfig', () => {
	it('wirft bei leerer Umgebung und nennt alle fehlenden Namen', () => {
		expect(() => loadConfig({})).toThrow(/ORIGIN/);
		expect(() => loadConfig({})).toThrow(/OIDC_ISSUER/);
		expect(() => loadConfig({})).toThrow(/SESSION_SECRET/);
		for (const name of Object.keys(valid)) {
			expect(() => loadConfig({})).toThrow(name);
		}
	});

	it('behandelt leere und nur aus Leerraum bestehende Werte als fehlend', () => {
		expect(() => loadConfig({ ...valid, OIDC_CLIENT_ID: '   ', DATA_DIR: '' })).toThrow(
			/OIDC_CLIENT_ID.*DATA_DIR|DATA_DIR.*OIDC_CLIENT_ID/
		);
	});

	it('liefert Standardwerte für die optionalen Variablen', () => {
		const config = loadConfig(valid);
		expect(config.origin).toEqual(new URL('https://spiele.example.org'));
		expect(config.oidcIssuer).toEqual(new URL('https://id.example.org/oidc/spiele/'));
		expect(config.oidcClientId).toBe('client-1');
		expect(config.oidcClientSecret).toBe('geheim');
		expect(config.dataDir).toBe('/data');
		expect(config.backupDir).toBe('/backup');
		expect(config.mcpAudiences).toEqual(['client-1', 'https://spiele.example.org/mcp']);
	});

	it('kennt nur diese Einstellungen', () => {
		expect(Object.keys(loadConfig(valid)).sort()).toEqual(
			[
				'backupDir',
				'dataDir',
				'mcpAudiences',
				'oidcClientId',
				'oidcClientSecret',
				'oidcIssuer',
				'oidcIssuerText',
				'origin',
				'sessionSecret'
			].sort()
		);
	});

	it('liest MCP_AUDIENCES kommagetrennt und ohne Leerraum', () => {
		const config = loadConfig({ ...valid, MCP_AUDIENCES: ' a , b,,c ' });
		expect(config.mcpAudiences).toEqual(['a', 'b', 'c']);
	});

	it('nimmt Client-ID und Adresse des MCP-Zugangs als Empfänger, wenn MCP_AUDIENCES leer ist', () => {
		const expected = ['client-1', 'https://spiele.example.org/mcp'];
		expect(loadConfig({ ...valid, MCP_AUDIENCES: ' , ' }).mcpAudiences).toEqual(expected);
		expect(loadConfig({ ...valid, MCP_AUDIENCES: undefined }).mcpAudiences).toEqual(expected);
	});

	it('bildet die Adresse des MCP-Zugangs wie die geschützte Ressource aus ORIGIN', () => {
		for (const origin of ['https://spiele.example.org/', 'https://spiele.example.org:8443/pfad?x=1']) {
			const config = loadConfig({ ...valid, ORIGIN: origin });
			expect(config.mcpAudiences).toEqual(['client-1', new URL('/mcp', origin).href]);
		}
		expect(loadConfig({ ...valid, ORIGIN: 'http://localhost:5173' }).mcpAudiences[1]).toBe(
			'http://localhost:5173/mcp'
		);
	});

	it('ersetzt die Standardempfänger vollständig, sobald MCP_AUDIENCES gesetzt ist', () => {
		expect(loadConfig({ ...valid, MCP_AUDIENCES: 'nur-dieser' }).mcpAudiences).toEqual([
			'nur-dieser'
		]);
	});

	it('behält den Aussteller so, wie er in OIDC_ISSUER steht', () => {
		const config = loadConfig({ ...valid, OIDC_ISSUER: ' https://id.example.org ' });
		expect(config.oidcIssuer.href).toBe('https://id.example.org/');
		expect(config.oidcIssuerText).toBe('https://id.example.org');
		expect(loadConfig(valid).oidcIssuerText).toBe('https://id.example.org/oidc/spiele/');
	});

	it('verlangt ein Sitzungsgeheimnis mit mindestens 32 Zeichen und verrät es nicht', () => {
		const short = 'kurz-und-geheim';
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

	it('lehnt den Platzhalter aus der Anleitung als Sitzungsgeheimnis ab, auch wenn er lang genug ist', () => {
		const placeholder = '<Ausgabe von: openssl rand -base64 48>';
		expect(placeholder.length).toBeGreaterThanOrEqual(32);
		for (const SESSION_SECRET of [placeholder, ` ${placeholder}`]) {
			expect(() => loadConfig({ ...valid, SESSION_SECRET })).toThrow(/SESSION_SECRET.*Platzhalter/);
			expect(() => loadConfig({ ...valid, SESSION_SECRET })).not.toThrow(/openssl/);
		}
		// Nur am Anfang: Base64 enthält das Zeichen nie, ein selbst gewähltes Geheimnis vielleicht.
		expect(loadConfig({ ...valid, SESSION_SECRET: `${'x'.repeat(32)}<` }).sessionSecret).toHaveLength(33);
	});

	it('lehnt Adressen ab, die keine http(s)-Adressen sind', () => {
		expect(() => loadConfig({ ...valid, ORIGIN: 'spiele.example.org' })).toThrow(/ORIGIN/);
		expect(() => loadConfig({ ...valid, OIDC_ISSUER: 'ftp://id.example.org' })).toThrow(
			/OIDC_ISSUER/
		);
	});

	it('erlaubt einen http-Aussteller nur auf localhost und 127.0.0.1', () => {
		for (const issuer of ['http://localhost:4174', 'http://127.0.0.1:4174', 'https://id.example.org']) {
			expect(loadConfig({ ...valid, OIDC_ISSUER: issuer }).oidcIssuer.href).toBe(
				new URL(issuer).href
			);
		}
		for (const issuer of [
			'http://id.example.org',
			'http://id.example.org:8080/oidc/spiele/',
			'http://localhost.example.org',
			'http://127.0.0.1.example.org',
			'http://10.0.0.5',
			'http://[::1]:4174'
		]) {
			expect(() => loadConfig({ ...valid, OIDC_ISSUER: issuer })).toThrow(/OIDC_ISSUER.*https/);
		}
	});

	it('nennt beim abgelehnten http-Aussteller die Adresse nicht', () => {
		const issuer = 'http://geheimer-host.example.org/pfad';
		expect(() => loadConfig({ ...valid, OIDC_ISSUER: issuer })).toThrow(/OIDC_ISSUER/);
		expect(() => loadConfig({ ...valid, OIDC_ISSUER: issuer })).not.toThrow(/geheimer-host/);
	});

	it('lässt für ORIGIN auch http zu', () => {
		expect(loadConfig({ ...valid, ORIGIN: 'http://spiele.example.org' }).origin.protocol).toBe(
			'http:'
		);
	});
});

describe('allowsInsecureRequests', () => {
	it('erlaubt http nur für localhost und 127.0.0.1', () => {
		expect(allowsInsecureRequests(new URL('http://localhost:4174'))).toBe(true);
		expect(allowsInsecureRequests(new URL('http://127.0.0.1:4174'))).toBe(true);
		expect(allowsInsecureRequests(new URL('http://id.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('http://localhost.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('http://127.0.0.1.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('http://10.0.0.5'))).toBe(false);
	});

	it('braucht für https nichts', () => {
		expect(allowsInsecureRequests(new URL('https://id.example.org'))).toBe(false);
		expect(allowsInsecureRequests(new URL('https://localhost'))).toBe(false);
	});
});
