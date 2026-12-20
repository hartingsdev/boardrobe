# Working on Boardrobe together

The local setup is in the [README](README.md#developing). The rules for code, interface and data are in [AGENTS.md](AGENTS.md); they apply to people and AI agents alike.

## From the idea to the live app

1. **Issue.** Write down bugs and ideas as an issue. Assign yourself before you start, so that nobody does the same work twice. Small things do not need an issue.
2. **Branch.** Start from the current `main`, with a short name such as `fix-diary-date`.
3. **Pull request.** Open it early as a draft if you want to talk about it. The tests run on every push and take about four minutes.
4. **Merge** once the tests are green. Changes to sign-in, database migrations or privacy need the approval of the lead (`hartingsdev`) first, who decides on their own changes alone; everything else you may merge yourself. Small changes to documentation may go straight to `main`.
5. **Rollout.** A build of `main` creates an image, but nothing goes live by itself. Whoever runs the server decides when. Say in the pull request if something has to be observed.

Two migrations with the same number are the most likely collision: agree beforehand if you both need one.

## Setting up Git

- The repository uses the SHA-256 object format. If your Git or editor cannot read it, update it first.
- Commits are signed so far. If you want to sign yours too: [instructions from GitHub](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits).

## Security

Report security problems directly to each other, not with details in an issue. If a secret ends up in a commit, deleting it is not enough: replace it.
