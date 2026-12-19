import { describe, expect, it, vi } from 'vitest';
import { IMAGE_MESSAGES, imageUrl, MAX_IMAGE_BYTES, savedWithoutPicture } from '#lib/games/picture.js';
import { applyPicture, chosenProblem, deletePicture, gameIdFromLocation, uploadPicture } from '#lib/games/picture-upload.js';

describe('imageUrl', () => {
	it('enthält die Kennung des Bildes, damit ein neues Bild eine neue Adresse hat', () => {
		const game = { id: 12, imageId: 'a'.repeat(32) };
		expect(imageUrl(game, 'klein')).toBe(`/spiele/12/bild?v=${'a'.repeat(32)}&groesse=klein`);
		expect(imageUrl(game, 'gross')).toBe(`/spiele/12/bild?v=${'a'.repeat(32)}&groesse=gross`);
		expect(imageUrl({ ...game, imageId: 'b'.repeat(32) }, 'gross')).not.toBe(imageUrl(game, 'gross'));
	});

	it('ist ohne Bild null', () => {
		expect(imageUrl({ id: 1, imageId: null }, 'gross')).toBeNull();
	});

	it('verschlüsselt, was nicht in eine Adresse gehört', () => {
		expect(imageUrl({ id: 1, imageId: 'a&b=c' }, 'gross')).toBe('/spiele/1/bild?v=a%26b%3Dc&groesse=gross');
	});
});

describe('savedWithoutPicture', () => {
	it('sagt, dass die Angaben gespeichert sind und das Bild nicht, und nennt den Grund', () => {
		expect(savedWithoutPicture(IMAGE_MESSAGES.format)).toBe(
			'Die Angaben sind gespeichert, das Bild nicht: Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.'
		);
	});
});

describe('chosenProblem', () => {
	it('lässt ein Bild bis 10 MB durch', () => {
		expect(chosenProblem(new File([new Uint8Array(1024)], 'a.jpg'))).toBeNull();
		expect(chosenProblem({ size: MAX_IMAGE_BYTES } as File)).toBeNull();
	});

	it('meldet ein größeres und ein leeres Bild, ohne den Server zu fragen', () => {
		expect(chosenProblem({ size: MAX_IMAGE_BYTES + 1 } as File)).toBe(IMAGE_MESSAGES.tooBig);
		expect(chosenProblem({ size: 0 } as File)).toBe(IMAGE_MESSAGES.empty);
	});
});

describe('uploadPicture', () => {
	const file = new File([new Uint8Array([1, 2, 3])], 'foto.jpg', { type: 'image/jpeg' });

	it('sendet das Bild als Body an die Route des Spiels, als Bytes und nicht als Formular', async () => {
		const send = vi.fn(async () => Response.json({ imageId: 'x' }));
		expect(await uploadPicture(7, file, send)).toEqual({ ok: true });
		const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/spiele/7/bild');
		expect(init.method).toBe('POST');
		expect(init.body).toBe(file);
		expect(init.credentials).toBeUndefined();
		expect(init.headers).toEqual({ 'content-type': 'application/octet-stream', accept: 'application/json' });
	});

	it.each([
		[400, { message: 'Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.' }, 'Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.'],
		[404, { message: 'Dieses Spiel gibt es nicht.' }, 'Dieses Spiel gibt es nicht.'],
		[413, { message: IMAGE_MESSAGES.tooBig }, IMAGE_MESSAGES.tooBig]
	])('nennt die Meldung der App bei %i', async (status, body, message) => {
		const result = await uploadPicture(7, file, async () => Response.json(body, { status }));
		expect(result).toEqual({ ok: false, message });
	});

	it('nennt die Meldung der App auch bei 503, wenn gerade zu viele Bilder warten', async () => {
		const message = 'Gerade werden viele Bilder verarbeitet. Versuch es in einer Minute noch einmal.';
		const result = await uploadPicture(7, file, async () => Response.json({ message }, { status: 503 }));
		expect(result).toEqual({ ok: false, message });
		// Eine 503 ohne Meldung (etwa vom Proxy) bekommt den allgemeinen Text.
		const plain = await uploadPicture(7, file, async () => new Response('<html>Bad Gateway</html>', { status: 503 }));
		expect(plain).toEqual({ ok: false, message: 'Das Bild konnte nicht gespeichert werden. Versuch es gleich noch einmal.' });
	});

	it('erkennt ein 413 ohne Meldung, etwa vom Proxy, als „zu groß“', async () => {
		const result = await uploadPicture(7, file, async () => new Response('<html>Request Entity Too Large</html>', { status: 413 }));
		expect(result).toEqual({ ok: false, message: IMAGE_MESSAGES.tooBig });
	});

	it('meldet eine abgelaufene Anmeldung', async () => {
		const result = await uploadPicture(7, file, async () => Response.json({ type: 'error', status: 401 }, { status: 401 }));
		expect(result).toEqual({
			ok: false,
			expired: true,
			message: 'Deine Anmeldung war abgelaufen. Wähle das Bild noch einmal.'
		});
	});

	it('meldet einen Fehler des Servers und eine fehlende Verbindung verständlich', async () => {
		const server = await uploadPicture(7, file, async () => new Response('Fehler', { status: 500 }));
		expect(server).toEqual({ ok: false, message: 'Das Bild konnte nicht gespeichert werden. Versuch es gleich noch einmal.' });
		const offline = await uploadPicture(7, file, async () => {
			throw new TypeError('Failed to fetch');
		});
		expect(offline).toEqual({
			ok: false,
			message: 'Das Bild konnte nicht gesendet werden. Prüfe die Verbindung und versuch es noch einmal.'
		});
	});

	it('nimmt eine Meldung nur, wenn sie Text ist', async () => {
		const result = await uploadPicture(7, file, async () => Response.json({ message: { böse: 1 } }, { status: 400 }));
		expect(result).toEqual({ ok: false, message: 'Das Bild konnte nicht gespeichert werden. Versuch es gleich noch einmal.' });
	});
});

describe('deletePicture', () => {
	it('löscht über DELETE', async () => {
		const send = vi.fn(async () => new Response(null, { status: 204 }));
		expect(await deletePicture(7, send)).toEqual({ ok: true });
		const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/spiele/7/bild');
		expect(init.method).toBe('DELETE');
		expect(init.headers).toEqual({ 'content-type': 'application/octet-stream', accept: 'application/json' });
	});

	it('meldet Fehler wie das Hochladen', async () => {
		expect(await deletePicture(7, async () => new Response(null, { status: 401 }))).toMatchObject({ ok: false, expired: true });
		expect(await deletePicture(7, async () => new Response(null, { status: 502 }))).toMatchObject({
			ok: false,
			message: 'Das Bild konnte nicht entfernt werden. Versuch es gleich noch einmal.'
		});
	});
});

describe('applyPicture', () => {
	const file = new File([new Uint8Array([1, 2, 3])], 'foto.jpg');
	const calls = () => {
		const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
		return { send, methods: () => send.mock.calls.map(([, init]) => init.method) };
	};

	it('sendet ein gewähltes Bild, auch wenn zugleich „entfernen“ steht: das neue Bild gilt', async () => {
		const { send, methods } = calls();
		expect(await applyPicture(7, { file, remove: true }, send)).toEqual({ ok: true });
		expect(methods()).toEqual(['POST']);
	});

	it('entfernt, wenn nur das gewünscht ist', async () => {
		const { send, methods } = calls();
		expect(await applyPicture(7, { file: null, remove: true }, send)).toEqual({ ok: true });
		expect(methods()).toEqual(['DELETE']);
	});

	it('tut ohne Wunsch nichts und fragt den Server nicht', async () => {
		const { send } = calls();
		expect(await applyPicture(7, { file: null, remove: false }, send)).toEqual({ ok: true });
		expect(send).not.toHaveBeenCalled();
	});

	it('prüft Größe und Leere vor dem Senden', async () => {
		const { send } = calls();
		const empty = new File([], 'leer.jpg');
		expect(await applyPicture(7, { file: empty, remove: false }, send)).toEqual({ ok: false, message: IMAGE_MESSAGES.empty });
		expect(send).not.toHaveBeenCalled();
	});

	it('gibt den Fehler weiter', async () => {
		const result = await applyPicture(7, { file, remove: false }, async () => Response.json({ message: 'Nein' }, { status: 400 }));
		expect(result).toEqual({ ok: false, message: 'Nein' });
	});
});

describe('gameIdFromLocation', () => {
	it('liest die Nummer aus dem Ziel nach dem Anlegen', () => {
		expect(gameIdFromLocation('/spiele/42')).toBe(42);
		expect(gameIdFromLocation('/spiele/42?personen=3')).toBe(42);
		expect(gameIdFromLocation('/spiele/neu')).toBeNull();
		expect(gameIdFromLocation('/spiele')).toBeNull();
		expect(gameIdFromLocation('/mehr/archiv')).toBeNull();
	});
});
