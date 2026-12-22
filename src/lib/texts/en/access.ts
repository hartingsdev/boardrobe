import { formats } from './formats.js';

/** The page “Connect agent” with the keys. */
export const access = {
	title: 'Connect agent',
	intro:
		'Once connected, your AI agent can add games from a photo of your shelf. It can also look things up, log plays and fill in what is missing.',
	askAgent: 'Which agent do you use?',
	agents: { claude: 'Claude', 'claude-code': 'Claude Code', codex: 'Codex', other: 'Other' },
	claudeUnavailable:
		'Claude in the browser and on your phone can’t sign in to this app yet. Whoever runs it can set that up. Claude Code already works, with a key.',
	claudeAdd: 'In Claude, go to “Connectors” and add a custom connector with this address:',
	claudeClientId: 'Enter this client ID. Leave the secret empty.',
	claudeConnect: 'Press “Connect” and sign in with the same account as here. You don’t need a key.',
	keyCreated: 'Your new key is already in the text below. Copy everything before you press “Done”.',
	keyNeeded: 'Create a key. It is shown only once, so keep the page open until you are done.',
	toKeys: 'Create a key',
	runCommand: 'Run this command in the terminal:',
	codexVariable:
		'Put this line into the profile of your shell and open a new terminal. Codex needs the variable every time it starts:',
	codexCommand: 'Run this command there:',
	otherAdd: 'Add a remote MCP server (“Streamable HTTP”) with this address:',
	otherHeader: 'Set this header. Some programs ask only for the key and call it “bearer token”.',
	tryOut: (app: string) => `Try it out. Ask: “Which games do I have in ${app}?”`,
	copyAddress: 'Copy address',
	copyClientId: 'Copy client ID',
	copyCommand: 'Copy command',
	copyLine: 'Copy line',
	copyHeader: 'Copy header',
	copyKey: 'Copy key',

	keys: 'Your keys',
	keysText:
		'Keys are for agents and scripts that can’t sign in themselves. Whoever has a key can get at your data, so make one for each program. You can revoke it at any time.',
	newKey: (name: string) => `Your new key “${name}”`,
	copyNow: 'Copy it now. It won’t be shown again.',
	done: 'Done',
	/** The question before the page is left while a new key is shown, with `copyNow` below it. */
	leaveTitle: 'Leave without the key?',
	stay: 'Stay here',
	leave: 'Leave',
	/** The question before the page is left while a key is being created or rotated, with one of the two below it. */
	leaveEarlyTitle: 'Leave before you see the key?',
	leaveCreating: 'It is being created right now. Leaving won’t stop that, and you would never see it.',
	leaveRotating: 'The old key is being replaced right now. Leaving won’t stop that, and you would never see the new one.',
	name: 'What is the key for?',
	nameHint: 'For example the name of the program.',
	readOnly: 'Read only',
	create: 'Create key',

	/** What a key may do and since when; days as `YYYY-MM-DD`. */
	facts: ({ readOnly, created, rotated }: { readOnly: boolean; created: string; rotated: string | null }) =>
		`${readOnly ? 'Read only' : 'Read and change'}, created on ${formats.day(created)}${rotated ? `, rotated on ${formats.day(rotated)}` : ''}`,
	lastUsed: (day: string) => `Last used on ${formats.day(day)}`,
	neverUsed: 'Never used',
	worksForever: 'Works without an end',
	worksUntil: (day: string) => `Works until ${formats.day(day)}`,
	expiredAfter: (day: string) => `Expired after ${formats.day(day)}`,
	expiresIn: (days: number) =>
		days === 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`,

	lifetime: 'How long should it work?',
	lifetimes: {
		'30': '30 days',
		'90': '90 days',
		'365': '1 year',
		none: 'No end',
		custom: 'Until a day you pick'
	},
	untilDay: (day: string) => `Until ${formats.day(day)}.`,
	untilRevoked: 'Until you revoke it.',
	lastDay: 'Last day',
	lastDayHint: 'It works until the end of this day.',

	rotate: 'Rotate',
	rotateNamed: (name: string) => `Rotate: ${name}`,
	rotateQuestion: (name: string) => `Replace “${name}” with a new key?`,
	rotateText: 'The old one stops working at once. Name and rights stay the same.',
	confirmRotate: 'Yes, rotate',
	revoke: 'Revoke',
	revokeNamed: (name: string) => `Revoke: ${name}`,
	revokeQuestion: (name: string) => `Revoke “${name}”? Programs with this key lose access immediately.`,
	confirmRevoke: 'Yes, revoke',
	revoked: (name: string) => `“${name}” has been revoked.`
};
