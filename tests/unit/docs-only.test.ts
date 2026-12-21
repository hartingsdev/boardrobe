import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));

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

/** Commits one changed file and returns the commit. */
function commit(path: string, text = String(Math.random())): string {
	mkdirSync(dirname(join(repo, path)), { recursive: true });
	writeFileSync(join(repo, path), text);
	git('add', '-A');
	git('commit', '-q', '-m', path);
	if (git('branch', '--show-current') === 'main') git('update-ref', 'refs/remotes/origin/main', 'HEAD');
	return git('rev-parse', 'HEAD');
}
/** What the workflow asks for a push to this branch. */
function docsOnly(branch: string, before = '0'.repeat(40)): string {
	const { status, stdout, stderr } = spawnSync('bash', [join(root, 'scripts/docs-only.sh'), branch, before], { cwd: repo, env, encoding: 'utf8' });
	expect(status, stderr).toBe(0);
	return stdout.trim();
}

let base: string;
beforeEach(() => {
	repo = mkdtempSync(join(tmpdir(), 'boardrobe-docs-'));
	git('init', '-q', '-b', 'main');
	commit('src/app.ts');
	base = commit('README.md');
	git('switch', '-q', '-c', 'work');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('may a push do without the tests?', () => {
	it('on a branch yes, if it differs from main only in Markdown', () => {
		commit('README.md');
		const before = commit('docs/more notes.md');
		expect(docsOnly('work')).toBe('true');
		expect(docsOnly('work', before)).toBe('true');
	});

	it('on a branch no, as soon as anything else has changed, also in an earlier push', () => {
		const code = commit('src/app.ts');
		expect(docsOnly('work', base)).toBe('false');
		commit('README.md');
		expect(docsOnly('work', code)).toBe('false');
	});

	it('what has changed on main since then does not count', () => {
		commit('README.md');
		git('switch', '-q', 'main');
		commit('src/other.ts');
		git('switch', '-q', 'work');
		expect(docsOnly('work')).toBe('true');
	});

	it('on a branch no, if it has nothing of its own: that commit of main may be red', () => {
		expect(docsOnly('work')).toBe('false');
		git('switch', '-q', 'main');
		commit('src/other.ts');
		expect(docsOnly('work')).toBe('false');
		git('switch', '-q', 'work');
		expect(docsOnly('work')).toBe('false');
	});

	it.each(['src/lib/text.md', 'static/help/about.md'])('Markdown that goes into the build counts as code: %s', (path) => {
		commit(path);
		expect(docsOnly('work')).toBe('false');
		git('switch', '-q', 'main');
		commit(path);
		expect(docsOnly('main', base)).toBe('false');
	});

	it('Markdown that goes into the image counts as code, and so does a file that is deleted or renamed to .md', () => {
		commit('THIRD-PARTY-NOTICES.md');
		expect(docsOnly('work')).toBe('false');
		git('reset', '-q', '--hard', base);
		git('mv', 'src/app.ts', 'src/app.md');
		git('commit', '-q', '-m', 'rename');
		expect(docsOnly('work')).toBe('false');
	});

	it('on main the push itself counts; if its start is unknown, the tests run', () => {
		git('switch', '-q', 'main');
		const docs = commit('README.md');
		expect(docsOnly('main', base)).toBe('true');
		commit('src/app.ts');
		commit('README.md');
		expect(docsOnly('main', docs)).toBe('false');
		for (const unknown of ['0'.repeat(40), 'f'.repeat(64), '']) expect(docsOnly('main', unknown)).toBe('false');
	});

	it('without a common start with main the tests run', () => {
		git('update-ref', '-d', 'refs/remotes/origin/main');
		commit('README.md');
		expect(docsOnly('work')).toBe('false');
	});
});

describe('.github/workflows/image.yml', () => {
	const workflow = readFileSync(join(root, '.github/workflows/image.yml'), 'utf8');

	it('starts for every push, so that the check “Tests” always gets a result', () => {
		expect(workflow).not.toContain('paths-ignore:');
		expect(workflow.match(/^    name: Tests$/gm)).toHaveLength(1);
	});

	it('gives that result even if the tests were skipped or cancelled', () => {
		const job = workflow.slice(workflow.indexOf('\n  tests:\n'), workflow.indexOf('\n  image:\n'));
		expect(job).toContain('name: Tests\n');
		expect(job).toContain('if: ${{ always() }}');
	});
});
