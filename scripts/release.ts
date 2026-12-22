// The rules for releases, used by .github/workflows/release.yml. Works in the Git repository of the current
// folder and changes nothing there.
//
//   node scripts/release.ts version release/1.0   prints the version for the current commit, or says why not
//   node scripts/release.ts notes 1.0.1           prints the draft of the release notes
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A reason to refuse the release, meant for the person who pushed. */
class Refused extends Error {}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** For questions Git answers with its exit code: 0 yes, 1 no, anything else is an error. */
function holds(...args: string[]): boolean {
	try {
		git(...args);
		return true;
	} catch (error) {
		if ((error as { status?: number }).status === 1) return false;
		throw error;
	}
}

const NUMBER = '(0|[1-9]\\d*)';
const BRANCH = new RegExp(`^release/${NUMBER}\\.${NUMBER}$`);
const VERSION = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);

type Version = [major: number, minor: number, patch: number];
const compare = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const parse = (text: string) => VERSION.exec(text)?.slice(1).map(Number) as Version | undefined;

/** All versions so far, the newest last. Other tags do not count. */
const versions = () =>
	git('tag', '--list')
		.split('\n')
		.map(parse)
		.filter((version) => version !== undefined)
		.sort(compare);

const commitOf = (ref: string) => git('rev-parse', '--verify', `${ref}^{commit}`);

/** The version the current commit of `branch` gets. A commit that already has one keeps it. */
function versionFor(branch: string): string {
	const line = BRANCH.exec(branch)?.slice(1).map(Number);
	if (!line) throw new Refused(`“${branch}” is no release branch. It has to look like this: release/1.0`);
	const name = line.join('.');
	const released = versions().filter(([major, minor]) => major === line[0] && minor === line[1]);
	const head = commitOf('HEAD');

	const same = released.findLast((version) => commitOf(`refs/tags/${version.join('.')}`) === head);
	if (same) return same.join('.');

	const last = released.at(-1);
	if (!last) {
		if (!holds('merge-base', '--is-ancestor', head, 'origin/main')) {
			throw new Refused(`The first version of ${branch} has to be a commit of main. Bring the change to main first, then create the branch again from there.`);
		}
		return `${name}.0`;
	}
	const before = last.join('.');
	if (!holds('merge-base', '--is-ancestor', `refs/tags/${before}`, head)) {
		throw new Refused(`This commit does not contain ${before}. A release branch only grows, its history is never rewritten.`);
	}
	// Why: the database remembers only its highest migration. One in between would later make the next minor
	// version skip its own (see docs/operations.md).
	if (!holds('diff', '--quiet', `refs/tags/${name}.0`, head, '--', 'migrations')) {
		throw new Refused(`migrations/ has changed since ${name}.0. A patch must not change the database: solve it in code or release the next minor version.`);
	}
	return `${name}.${last[2] + 1}`;
}

/** The notes for the people who use the app. The file imports nothing, so Node can run it as it is. */
const NOTES = 'src/lib/texts/en/whats-new.ts';

/**
 * What the page “What’s new” says about `version` in English. Refuses a version that would tell people nothing, or that
 * would already tell them about a later one.
 */
async function newsOf(version: string): Promise<readonly string[]> {
	if (!existsSync(NOTES)) throw new Refused(`${NOTES} is missing. It tells the people who use the app what is new.`);
	const { notes } = (await import(pathToFileURL(resolve(NOTES)).href)) as { notes: Record<string, readonly string[]> };
	const news = notes[version] ?? [];
	if (!news.length) {
		throw new Refused(`${NOTES} has no notes for ${version}. Write what is new for the people who use the app, in every language, bring it to main and then to the release branch.`);
	}
	const [newest] = Object.keys(notes);
	if (newest !== version) {
		throw new Refused(`${NOTES} starts with ${newest}, not with ${version}. A release must not contain the notes of a later version: take them out on the release branch, in every language.`);
	}
	return news;
}

/** Number of the newest migration in `ref`, which is the version of the database there. */
const databaseVersion = (ref: string) =>
	Math.max(0, ...git('ls-tree', '--name-only', ref, 'migrations/').split('\n').map((path) => Number(/^migrations\/(\d+)_/.exec(path)?.[1] ?? 0)));

async function notesFor(text: string): Promise<string> {
	const version = parse(text);
	if (!version) throw new Refused(`“${text}” is no version. It has to look like this: 1.0.1`);
	const before = versions().findLast((other) => compare(other, version) < 0)?.join('.');
	const database = databaseVersion('HEAD');
	const old = before === undefined ? undefined : databaseVersion(`refs/tags/${before}`);
	const changes = before === undefined ? '' : git('log', '--no-merges', '--format=- %s', `refs/tags/${before}..HEAD`);
	return [
		'## What’s new',
		(await newsOf(text)).map((note) => `- ${note}`).join('\n'),
		'## Changes',
		before === undefined ? 'First version.' : changes || 'Rebuilt without changes to the app.',
		'## For the rollout',
		'<!-- What has to be done or observed, from the pull requests. Otherwise: Nothing. -->',
		'## Database',
		old === undefined
			? `Version ${database}.`
			: old === database
				? `Unchanged, version ${database}.`
				: `Version ${old} becomes ${database}. Going back needs a backup from before the update.`
	].join('\n\n');
}

const [command, argument = ''] = process.argv.slice(2);
try {
	if (command === 'version') {
		const version = versionFor(argument);
		await newsOf(version);
		console.log(version);
	} else if (command === 'notes') console.log(await notesFor(argument));
	else throw new Refused('Use: node scripts/release.ts version <branch> | notes <version>');
} catch (error) {
	if (!(error instanceof Refused)) throw error;
	console.error(error.message);
	process.exitCode = 1;
}
