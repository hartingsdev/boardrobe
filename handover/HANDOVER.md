# Handover: finishing Boardrobe 1.3.0

State of 22 December 2026, 15:50. This branch only carries this file and material that is not in `main`. **Never merge it; delete it when the drafts in it are no longer needed.**

## Where things stand

| What | Where | State |
|---|---|---|
| #62 forgiving search, #67 lost tag, #42 share by link | `main` (6a0fea0) | merged |
| #75 accessibility, part 1 | #78, `fix/75-accessibility` | all checks green, second review missing |
| #76 unreliable tests | #80, `test/76-unreliable-tests` | all checks green, measurements and review missing |
| “What’s new” for 1.3.0 | #81, `docs/notes-1.3.0` | all checks green, merge last |
| #79 low windows, very large text, required fields | `drafts-79/` here | planned for 1.3.1, not part of 1.3.0 |

Live is 1.2.1. Nothing has been released or rolled out for 1.3.0. The pull requests are drafts on purpose: green checks alone are not enough.

## Setting up another computer

1. Clone with a Git that knows SHA-256 repositories, use Node as in `package.json`, then `npm ci` and `npx playwright install chromium`.
2. Sign in with `gh auth login`. Commits are signed: the SSH signing key must be available, and Git set to sign with it.
3. Read `AGENTS.md` and `CONTRIBUTING.md`. `npm run dev:all` starts the app with a test sign-in; browser tests take other ports with `E2E_PORT_BASE`.

## Steps

The complete list with the findings to check is the comment [“To finish 1.3.0” on #78](https://github.com/hartingsdev/boardrobe/pull/78#issuecomment-7955230869). In short:

1. **#78:** let somebody fresh review everything after 99b5c78, fix what is found, mark as ready, merge.
2. **#80:** merge `main` into it. Conflict in `tests/e2e/stats.spec.ts` (“25 days ago”): keep the version of #80, with `Game\\s+16` in the pattern. Repeat the changed tests under load, review, mark as ready, merge.
3. **#81:** merge.
4. **Release:** create `release/1.3` from `main`:

   ```sh
   git fetch origin
   git push origin origin/main:refs/heads/release/1.3
   ```

   Tag, image and draft follow by themselves. Fill in “For the rollout” from the comment on #78, show the draft to the lead, publish only after their OK.
5. **Rollout:** only on the word of the lead. Backup first (database 13 becomes 14). Keep `/s/…` out of the logs of the reverse proxy before the first link is created.

## Rules that are easy to miss

- Only the lead decides on creating the release branch, publishing and rolling out, each time.
- Changes with a migration, sign-in or privacy need the lead's approval before the merge. None of the three pull requests has any.
- No automatic retries and no fixed waits in tests.
- Visible changes: clickable variants first.

## Afterwards

- **#79 (1.3.1):** `drafts-79/accessibility-75.html` has the first drafts, open it in a browser. They are **unfinished and unchecked**: go through all variants before anybody chooses from them. The scripts beside it run from the root of the repository; `sheet.mjs` and `check.mjs` need `npx playwright install chromium`.
- **#75:** what is left is the check with a real screen reader, by a person: `review-75/geraete-check.md` (in German). All findings: `review-75/findings.md`. M5 (only one error per attempt) and M17 (offline ends on the browser's error page) still need issues of their own; M16 waits for the screen reader check.
- **Later versions:** `drafts-later/` has the clickable drafts (in German) from which the lead has already chosen. Build these variants, no new round of drafts:
  - #29 calendar in the diary (1.4.0): `calendar-29.html`, variant **A**
  - #41 game night (1.5.0): `game-night-41.html`, variant **A**
  - #40 insights (1.6.0): `insights-40.html`, variant **A** for now
  - #30, #59 and #70 still need variants to choose from.
  - `word-list-de.md` is the approved list of German words for the interface.
- Delete the merged branches and this one, once the drafts are no longer needed.
