import { formats } from './formats.js';
import type { Texts } from '../types.js';

export const access: Texts['access'] = {
	title: 'KI verbinden',
	intro:
		'Ist deine KI verbunden, kann sie Spiele anhand eines Fotos von deinem Regal hinzufügen. Sie kann auch nachschlagen, Partien eintragen und ergänzen, was fehlt.',
	askAgent: 'Welche KI nutzt du?',
	agents: { claude: 'Claude', 'claude-code': 'Claude Code', codex: 'Codex', other: 'Andere' },
	claudeUnavailable:
		'Claude im Browser und auf dem Handy kann sich bei dieser App noch nicht anmelden. Wer die App betreibt, kann das einrichten. Claude Code funktioniert schon jetzt, mit einem Schlüssel.',
	claudeAdd: 'Geh in Claude zu den Konnektoren („Connectors“) und füge einen eigenen mit dieser Adresse hinzu:',
	claudeClientId: 'Trag diese Client-ID ein. Das Secret bleibt leer.',
	claudeConnect:
		'Wähle dort „Verbinden“ und melde dich mit demselben Konto an wie hier. Einen Schlüssel brauchst du nicht.',
	keyCreated: 'Dein neuer Schlüssel steht schon im Text darunter. Kopiere alles, bevor du „Fertig“ wählst.',
	keyNeeded: 'Erstelle einen Schlüssel. Er wird nur einmal gezeigt, also lass die Seite offen, bis du fertig bist.',
	toKeys: 'Schlüssel erstellen',
	runCommand: 'Führ diesen Befehl im Terminal aus:',
	codexVariable:
		'Schreib diese Zeile in das Profil deiner Shell und öffne ein neues Terminal. Codex braucht die Variable bei jedem Start:',
	codexCommand: 'Führ dort diesen Befehl aus:',
	otherAdd: 'Füge einen Remote-MCP-Server („Streamable HTTP“) mit dieser Adresse hinzu:',
	otherHeader: 'Setz diesen Header. Manche Programme fragen nur nach dem Schlüssel und nennen ihn „Bearer Token“.',
	tryOut: (app) => `Probier es aus. Frag: „Welche Spiele habe ich in ${app}?“`,
	copyAddress: 'Adresse kopieren',
	copyClientId: 'Client-ID kopieren',
	copyCommand: 'Befehl kopieren',
	copyLine: 'Zeile kopieren',
	copyHeader: 'Header kopieren',
	copyKey: 'Schlüssel kopieren',

	keys: 'Deine Schlüssel',
	keysText:
		'Schlüssel sind für KIs und Skripte, die sich nicht selbst anmelden können. Wer einen Schlüssel hat, kommt an deine Daten. Erstelle also für jedes Programm einen eigenen. Du kannst ihn jederzeit sperren.',
	newKey: (name) => `Dein neuer Schlüssel „${name}“`,
	copyNow: 'Kopiere ihn jetzt. Er wird nicht noch einmal gezeigt.',
	done: 'Fertig',
	leaveTitle: 'Ohne den Schlüssel weitergehen?',
	stay: 'Hier bleiben',
	leave: 'Weitergehen',
	leaveEarlyTitle: 'Weitergehen, bevor du den Schlüssel siehst?',
	leaveCreating: 'Er wird gerade erstellt. Weggehen hält das nicht auf, und du siehst ihn dann nie.',
	leaveRotating: 'Der alte Schlüssel wird gerade ersetzt. Weggehen hält das nicht auf, und den neuen siehst du dann nie.',
	name: 'Wofür ist der Schlüssel?',
	nameHint: 'Zum Beispiel der Name des Programms.',
	readOnly: 'Nur lesen',
	create: 'Schlüssel erstellen',

	facts: ({ readOnly, created, rotated }) => {
		const rights = readOnly ? 'Nur lesen' : 'Lesen und ändern';
		return rotated
			? `${rights}, erstellt am ${formats.day(created)}, erneuert am ${formats.day(rotated)}`
			: `${rights}, erstellt am ${formats.day(created)}`;
	},
	lastUsed: (day) => `Zuletzt benutzt am ${formats.day(day)}`,
	neverUsed: 'Nie benutzt',
	worksForever: 'Läuft nicht ab',
	worksUntil: (day) => `Gilt bis ${formats.day(day)}`,
	expiredAfter: (day) => `Abgelaufen, galt bis ${formats.day(day)}`,
	expiresIn: (days) =>
		days === 0 ? 'Läuft heute ab' : days === 1 ? 'Läuft morgen ab' : `Läuft in ${days} Tagen ab`,

	lifetime: 'Wie lange soll er gelten?',
	lifetimes: {
		'30': '30 Tage',
		'90': '90 Tage',
		'365': '1 Jahr',
		none: 'Ohne Ende',
		custom: 'Bis zu einem Tag deiner Wahl'
	},
	untilDay: (day) => `Bis ${formats.day(day)}.`,
	untilRevoked: 'Bis du ihn sperrst.',
	lastDay: 'Letzter Tag',
	lastDayHint: 'Er gilt bis zum Ende dieses Tages.',

	rotate: 'Erneuern',
	rotateNamed: (name) => `Erneuern: ${name}`,
	rotateQuestion: (name) => `„${name}“ durch einen neuen Schlüssel ersetzen?`,
	rotateText: 'Der alte gilt dann sofort nicht mehr. Name und Rechte bleiben gleich.',
	confirmRotate: 'Ja, erneuern',
	revoke: 'Sperren',
	revokeNamed: (name) => `Sperren: ${name}`,
	revokeQuestion: (name) =>
		`„${name}“ endgültig sperren? Programme mit diesem Schlüssel verlieren sofort den Zugriff auf deine Daten.`,
	confirmRevoke: 'Ja, sperren',
	revoked: (name) => `„${name}“ ist gesperrt.`
};
