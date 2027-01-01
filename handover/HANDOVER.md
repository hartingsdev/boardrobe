# Handover: releasing Boardrobe 1.3.0

State of 1 January 2027. This branch only carries this file and material that is not in `main`. **Never merge it; delete it when the drafts in it are no longer needed.**

## Where things stand

- Everything built for 1.3.0 is in `main` (5ddd24d, #99). CI and the image build of that commit passed.
- Latest release is 1.2.1. There is no `release/1.3` yet; nothing has been released or rolled out since.
- The “What’s new” notes for 1.3.0 are on `main`.
- No work is left only on the old computer. Its local branches and worktrees are all merged and can stay behind.

## Setting up another computer

1. Clone with a Git that knows SHA-256 repositories, use Node as in `package.json`, then `npm ci` and `npx playwright install chromium`. Without a compiler, `npm ci --ignore-scripts` works too.
2. Sign in with `gh auth login`. Commits are signed: the SSH signing key must be available in the agent, and Git set to sign with it. Never create a key or switch signing off; if signing fails, stop.
3. Read `AGENTS.md` and `CONTRIBUTING.md`. `npm run dev:all` starts the app with a test sign-in; browser tests take other ports with `E2E_PORT_BASE`.
4. This file: `git fetch && git show origin/handover/1.3.0:handover/HANDOVER.md`.

The browser tests can also run in the Playwright image, from the root of the repository (about 10 to 13 minutes; take the tag that matches the Playwright version):

```sh
docker run --rm --ipc=host --user $(id -u):$(id -g) -e HOME=/tmp -e CI=1 -v "$PWD":"$PWD" -w "$PWD" \
  mcr.microsoft.com/playwright:v1.66.1-noble bash -c 'npm run build && npx playwright test --workers=4 --reporter=dot'
```

Last local run, before #99 was merged: `npm run check` 0 errors and 49 warnings, 2644 unit tests and 1302 browser tests passed (Chromium only).

## Open before the release of 1.3.0

1. **Decide the number.** `CONTRIBUTING.md` says 2.0.0 if whoever runs the app has to do something, for example for a changed sign-in. #88 asks for the scope `offline_access`. If the provider has to be changed for it, that is the case; otherwise 1.3.0. For 2.0.0 the notes in `whats-new.ts` need the new number too.
2. **#75** is still open in milestone 1.3.0. What is left is the check with a real screen reader (`review-75/geraete-check.md`, in German). The lead said it is not that important. Close it or move it.
3. **Not independently read:** the last change of #99, in `arrived()` in `src/lib/games/submit.ts` (it no longer waits for a navigation that was stopped without a connection). Tests cover it.

## Release and rollout

Only on the word of the lead, each step.

1. Create the release branch:

   ```sh
   git fetch origin
   git push origin origin/main:refs/heads/release/1.3
   ```

   Tag, image and draft follow by themselves. Fill in “For the rollout” (below), show the draft to the lead, publish only after their OK.
2. Rollout:
   - Back up first. Migrations 14 (share links) and 15 (provider check) run; the comment on #78 only names 14. Going back needs the backup.
   - The sign-in provider has to grant `offline_access` (#88). Everybody signs in once after the update; keys stop until then. Check that the log does not warn about a missing refresh token.
   - #88 has **not been tried against a real provider**.
   - Keep `/s/…` out of the logs of the reverse proxy before the first share link is created.

## Small things left over

- From the review of #96 (all errors of a form at once), not fixed, no release blockers:
  - With best and maximum player counts, an error can move from one field to another between two attempts.
  - The fieldsets in `PlayForm` have no `tabindex`, so the focus may go nowhere.
- #98: a flaky browser test in `tests/e2e/leave.spec.ts`.
- Dependabot opened #100 (`oidc-provider`), #101 and #102 (both fonts, new major versions) today. Not looked at.

## Rules that are easy to miss

- Only the lead decides on creating the release branch, publishing and rolling out.
- Nothing is pushed to `main` or merged unless the lead said so.
- Changes with a migration, sign-in or privacy need the lead's approval before the merge.
- No automatic retries and no fixed waits in tests.
- Visible changes: clickable variants first.
- Never use the live app or its connector for tests.

## Later versions

The milestones have moved by one since the feedback button (#85) became 1.4.0.

- **#79 (1.3.1):** `drafts-79/accessibility-75.html` has first drafts. They are **unfinished and unchecked**: go through all variants before anybody chooses. The scripts beside it run from the root of the repository; `sheet.mjs` and `check.mjs` need `npx playwright install chromium`.
- `drafts-later/` has clickable drafts (in German) from which the lead has already chosen. Build these variants, no new round of drafts:
  - #29 calendar in the diary (1.5.0): `calendar-29.html`, variant **A**
  - #41 game night (1.6.0): `game-night-41.html`, variant **A**
  - #40 insights (1.7.0): `insights-40.html`, variant **A** for now
  - #30, #59 and #70 still need variants to choose from.
  - `word-list-de.md` is the approved list of German words for the interface.
