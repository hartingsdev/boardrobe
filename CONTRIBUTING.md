# Working on Boardrobe together

The local setup is in [docs/development.md](docs/development.md#developing). The rules for code, interface and data are in [AGENTS.md](AGENTS.md); they apply to people and AI agents alike.

## From the idea to the live app

1. **Issue.** Write down bugs and ideas as an issue. Assign yourself before you start, so that nobody does the same work twice. Small things do not need an issue.
2. **Branch.** Start from the current `main`, with a short name such as `fix-diary-date`.
3. **Pull request.** Write “Closes #12” in the description, then the issue closes with the merge. Open it early as a draft if you want to talk about it. The tests run on every push and take about four minutes.
4. **Merge** once the tests are green. Changes to sign-in, database migrations or privacy need the approval of the lead (`hartingsdev`) first, who decides on their own changes alone; everything else you may merge yourself. Small changes to documentation may go straight to `main`.
5. **Release.** When enough has come together, the lead creates a release branch from `main`, see below. Say in the pull request if something has to be observed.
6. **Rollout.** Nothing goes live by itself. Whoever runs the server decides when a version is installed.

Two migrations with the same number are the most likely collision: agree beforehand if you both need one.

## Releases

A version is a fixed state of the app with a number, for example `1.0.0`. Only versions are installed on the server. **You create a branch, GitHub does the rest:** it runs the tests, builds the image, sets the tag, uploads the image and prepares a draft of the release. If a test fails, there is no version, and the number stays free.

Only the lead creates release branches and pushes to them.

**Where the version lives.** The image build (`.github/actions/image`) passes the number as the build argument `APP_VERSION` of the `Dockerfile`, and the app reads it from the environment (`src/lib/server/version.ts`; `development` without it). It shows in the startup log, under “My stuff”, in the MCP server info and in the image label. The `"version"` in `package.json` is a placeholder (`0.0.1`) that is never updated; do not bump it.

| Number | When |
|---|---|
| `2.0.0` | Whoever runs the app or uses its API has to do something: a new required variable, a changed sign-in, an incompatible change to REST, MCP or the export |
| `1.1.0` | Everything else that is new on `main`, with or without a migration |
| `1.0.1` | Only fixes for `1.0`, without a migration and without a new required variable |

**What’s new.** Before a version is released, it needs its notes for the page “What’s new”, written for the people who use the app: plain words, only what they notice, the newest version first. They are in `src/lib/texts/en/whats-new.ts` and, in the same order, in the file of every other language. A version without notes is refused before it gets a tag. That also holds for a fix, even if it only rebuilds the image: add its notes on `main` and carry them over with the fix. Only `release/1.0` and `release/1.1` do without: they have neither the page nor the check.

**New version.** Create the branch `release/1.1` from `main`: on GitHub under “Branches” → “New branch”, or with

```sh
git fetch origin
git push origin origin/main:refs/heads/release/1.1
```

After about five minutes `1.1.0` exists. Open the draft under “Releases”; it starts with the notes in English. Fill in “For the rollout” from the pull requests and publish it. The line under “Image” is what the server needs.

**Fix for an older version.** Merge it on `main` first, then carry it over. This push becomes `1.0.1`:

```sh
git fetch origin
git switch release/1.0 && git pull --ff-only
git cherry-pick -x <commit>
git push origin release/1.0
```

- If it does not fit without conflicts, open a pull request against `release/1.0` instead of pushing.
- If the notes of a later version are already on `main`, the cherry-pick conflicts in `whats-new.ts`. On the release branch keep only the notes up to the version you are releasing, in every language: they must not start with a later one.
- If the code no longer exists on `main`, make the fix on the release branch directly.
- Update a vulnerable package on the release branch itself instead of carrying over `package-lock.json`. If only Node or Debian in the image needs the fix, carrying over the notes is enough; on `release/1.0` and `release/1.1`, an empty commit: `git commit --allow-empty -m "fix: Rebuild with the current base image"`.

**Why a fix must not contain a migration:** the database remembers only its highest migration. If `1.0.1` brought along number 10 while `main` already had 8 and 9, the later update to `1.1` would never run 8 and 9, without any message. GitHub refuses such a version. Solve it in code, or release the next minor version.

The line that is live gets security fixes and serious bug fixes until its successor has been running for two weeks.

## Setting up Git

- The repository uses the SHA-256 object format. If your Git or editor cannot read it, update it first.
- Commits are signed so far. If you want to sign yours too: [instructions from GitHub](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits).

## License of contributions

Boardrobe is licensed under the [GNU Affero General Public License, version 3](LICENSE). By opening a pull request you agree that your contribution is offered under the same terms, and that you have the right to do so. Nothing else is signed. A new production dependency needs a licence that works with the AGPL (MIT, ISC, BSD, Apache-2.0 do); run `npm run notices` afterwards.

## Security

Report security problems directly to each other, not with details in an issue. If a secret ends up in a commit, deleting it is not enough: replace it.
