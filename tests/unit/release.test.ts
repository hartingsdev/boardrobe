import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newestNotes, notes } from '../../src/lib/texts/en/whats-new';

const script = fileURLToPath(new URL('../../scripts/release.ts', import.meta.url));
const NOTES = 'src/lib/texts/en/whats-new.ts';
const realNotes = fileURLToPath(new URL(`../../${NOTES}`, import.meta.url));

// Every test has a repository of its own and nothing of the settings on this machine, signing in particular.
const env = {
	...process.env,
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_SYSTEM: '/dev/null',
	GIT_AUTHOR_NAME: 'Test',
	GIT_AUTHOR_EMAIL: 'test@example.org',
	GIT_COMMITTER_NAME: 'Test',
	GIT_COMMITTER_EMAIL: 'test@example.org'
};
let repo: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();

function commit(subject: string, path = 'app.txt') {
	mkdirSync(join(repo, 'migrations'), { recursive: true });
	writeFileSync(join(repo, path), subject);
	git('add', '-A');
	git('commit', '-q', '-m', subject);
	// What a checkout on GitHub brings along.
	if (git('branch', '--show-current') === 'main') git('update-ref', 'refs/remotes/origin/main', 'HEAD');
}
/** The notes for the people who use the app, the newest version first. */
function writeNotes(notes: Record<string, string[]>) {
	mkdirSync(join(repo, 'src/lib/texts/en'), { recursive: true });
	writeFileSync(join(repo, NOTES), `export const notes = ${JSON.stringify(notes)} as const;\n`);
}

/** Sets the tag like the workflow does after a successful release. */
const released = (version: string) => git('tag', version);

function run(...args: string[]) {
	const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd: repo, env, encoding: 'utf8' });
	return { status, output: stdout.trim(), problem: stderr.trim() };
}
const version = (branch: string) => run('version', branch);
/** The same with notes for `noted` in place, as every release has them. They are not committed and gone afterwards. */
function withNotes(noted: string, ...args: string[]) {
	writeNotes({ [noted]: [`New in ${noted}.`], '0.9.0': ['Old.'] });
	const result = run(...args);
	git('checkout', '-q', '--', NOTES);
	return result;
}

beforeEach(() => {
	repo = mkdtempSync(join(tmpdir(), 'boardrobe-release-'));
	git('init', '-q', '-b', 'main');
	writeNotes({ '1.0.0': ['New in 1.0.0.'] });
	commit('feat: Begin', 'migrations/0001_init.sql');
	commit('feat: Second table', 'migrations/0002_second.sql');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('the version of a release branch', () => {
	it('starts at .0 and counts up with every release', () => {
		git('switch', '-q', '-c', 'release/1.0');
		expect(version('release/1.0')).toEqual({ status: 0, output: '1.0.0', problem: '' });
		released('1.0.0');
		commit('fix: One');
		expect(withNotes('1.0.1', 'version', 'release/1.0').output).toBe('1.0.1');
		released('1.0.1');
		commit('fix: Two');
		commit('fix: Three');
		expect(withNotes('1.0.2', 'version', 'release/1.0').output).toBe('1.0.2');
	});

	it('counts as numbers, not as text', () => {
		git('switch', '-q', '-c', 'release/1.0');
		for (let patch = 0; patch <= 10; patch += 1) {
			if (patch) commit(`fix: Number ${patch}`);
			released(`1.0.${patch}`);
		}
		commit('fix: Next');
		expect(withNotes('1.0.11', 'version', 'release/1.0').output).toBe('1.0.11');
	});

	it('stays the same when a run is repeated for the same commit', () => {
		git('switch', '-q', '-c', 'release/1.0');
		released('1.0.0');
		expect(withNotes('1.0.0', 'version', 'release/1.0').output).toBe('1.0.0');
	});

	it('gives the number of a failed release to the next attempt', () => {
		git('switch', '-q', '-c', 'release/1.0');
		released('1.0.0');
		commit('fix: Broken');
		expect(withNotes('1.0.1', 'version', 'release/1.0').output).toBe('1.0.1');
		commit('fix: Repaired');
		expect(withNotes('1.0.1', 'version', 'release/1.0').output).toBe('1.0.1');
	});

	it('is independent of other lines and other tags', () => {
		released('1.0.0');
		git('tag', 'v9.9.9');
		git('tag', '1.1.0-test');
		commit('feat: More');
		git('switch', '-q', '-c', 'release/1.1');
		expect(withNotes('1.1.0', 'version', 'release/1.1').output).toBe('1.1.0');
		released('1.1.0');
		git('switch', '-q', '-c', 'release/1.0', '1.0.0');
		commit('fix: Old line');
		expect(withNotes('1.0.1', 'version', 'release/1.0').output).toBe('1.0.1');
	});

	it.each(['main', 'release/1', 'release/1.0.0', 'release/01.0', 'release/1.x', 'release/v1.0', 'x/release/1.0', ''])(
		'refuses the branch name “%s”',
		(branch) => {
			const { status, output, problem } = version(branch);
			expect(status).toBe(1);
			expect(output).toBe('');
			expect(problem).toContain('no release branch');
		}
	);

	it('refuses a first version that is not on main', () => {
		git('switch', '-q', '-c', 'release/1.0');
		commit('fix: Only here');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining('has to be a commit of main') });
	});

	it('refuses a patch that changes the database, whether added or edited', () => {
		git('switch', '-q', '-c', 'release/1.0');
		released('1.0.0');
		commit('fix: With a table', 'migrations/0003_third.sql');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining('must not change the database') });
		git('reset', '-q', '--hard', '1.0.0');
		commit('fix: Edited', 'migrations/0001_init.sql');
		expect(version('release/1.0').status).toBe(1);
	});

	it('refuses a branch whose history has been rewritten', () => {
		git('switch', '-q', '-c', 'release/1.0');
		released('1.0.0');
		commit('fix: One');
		released('1.0.1');
		git('reset', '-q', '--hard', '1.0.0');
		commit('fix: Something else');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining('does not contain 1.0.1') });
	});
});

describe('the notes for the people who use the app', () => {
	it.each([
		['is missing', { '0.9.0': ['Old.'] }],
		['is empty', { '1.0.0': [] }]
	])('refuses a version whose entry %s', (_, notes) => {
		writeNotes(notes);
		commit('docs: Notes');
		git('switch', '-q', '-c', 'release/1.0');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining('no notes for 1.0.0') });
	});

	it('refuses a fix without notes too', () => {
		writeNotes({ '1.0.0': ['First.'] });
		commit('docs: Notes');
		git('switch', '-q', '-c', 'release/1.0');
		released('1.0.0');
		commit('fix: One');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining('no notes for 1.0.1') });
	});

	it('refuses a version while a later one is already in the notes, which would go out with it', () => {
		writeNotes({ '1.1.0': ['Not released yet.'], '1.0.0': ['First.'] });
		commit('docs: Notes');
		git('switch', '-q', '-c', 'release/1.0');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining('starts with 1.1.0, not with 1.0.0') });
	});

	it('refuses a version if the file is not there', () => {
		rmSync(join(repo, NOTES));
		commit('chore: Without notes');
		git('switch', '-q', '-c', 'release/1.0');
		expect(version('release/1.0')).toMatchObject({ status: 1, output: '', problem: expect.stringContaining(`${NOTES} is missing`) });
	});

	it('reads the real file', () => {
		copyFileSync(realNotes, join(repo, NOTES));
		const [first] = (notes as Record<string, readonly string[]>)[newestNotes];
		expect(run('notes', newestNotes)).toMatchObject({ status: 0, output: expect.stringContaining(`- ${first}`) });
	});
});

describe('the draft of the release notes', () => {
	it('starts with what is new for the people who use the app', () => {
		released('1.0.0');
		commit('fix: Something technical');
		const { output } = withNotes('1.0.1', 'notes', '1.0.1');
		expect(output).toMatch(/^## What’s new\n\n- New in 1\.0\.1\.\n\n## Changes\n\n- fix: Something technical\n/);
	});

	it('names changes and database since the version before', () => {
		released('1.0.0');
		commit('feat: Third table', 'migrations/0003_third.sql');
		commit('fix: “Quotes” & $(signs) stay text');
		const { status, output } = withNotes('1.1.0', 'notes', '1.1.0');
		expect(status).toBe(0);
		expect(output).toContain('- fix: “Quotes” & $(signs) stay text\n- feat: Third table');
		expect(output).not.toContain('Second table');
		expect(output).toContain('Version 2 becomes 3. Going back needs a backup');
		expect(output).toContain('## For the rollout');
	});

	it('compares a patch with its own line, not with the newest version', () => {
		released('1.0.0');
		commit('feat: Third table', 'migrations/0003_third.sql');
		released('1.1.0');
		git('switch', '-q', '-c', 'release/1.0', '1.0.0');
		commit('fix: Old line');
		const { output } = withNotes('1.0.1', 'notes', '1.0.1');
		expect(output).toContain('- fix: Old line');
		expect(output).not.toContain('Third table');
		expect(output).toContain('Unchanged, version 2.');
	});

	it('also works for the first version', () => {
		const { output } = withNotes('1.0.0', 'notes', '1.0.0');
		expect(output).toContain('First version.');
		expect(output).toContain('Version 2.');
	});

	it('refuses anything that is no version', () => {
		for (const text of ['1.0', 'v1.0.0', '']) expect(run('notes', text).status).toBe(1);
		expect(run().status).toBe(1);
	});
});
